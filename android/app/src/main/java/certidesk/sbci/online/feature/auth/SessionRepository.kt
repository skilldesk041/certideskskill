package certidesk.sbci.online.feature.auth

import android.content.Context
import certidesk.sbci.online.core.network.CertiDeskApi
import certidesk.sbci.online.core.network.IdentifierRequestDto
import certidesk.sbci.online.core.network.PasswordDto
import certidesk.sbci.online.core.network.SecureSessionCookies
import certidesk.sbci.online.core.network.SessionRequestDto
import certidesk.sbci.online.core.network.UserDto
import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuth
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import retrofit2.HttpException
import javax.inject.Inject
import javax.inject.Singleton

enum class Portal(val wire: String, val label: String) {
    Institute("institute", "Institute staff and admin"),
    Student("student", "Student"),
    SuperAdmin("super_admin", "Super Admin");

    fun accepts(role: String): Boolean = when (this) {
        Institute -> role == "staff" || role == "institute_admin"
        Student -> role == "student"
        SuperAdmin -> role == "super_admin"
    }
}

@Singleton
class SessionRepository @Inject constructor(
    @ApplicationContext private val context: Context,
    private val api: CertiDeskApi,
    private val cookies: SecureSessionCookies,
) {
    private fun auth(): FirebaseAuth = FirebaseAuth.getInstance(
        FirebaseApp.getApps(context).firstOrNull()
            ?: error("Firebase is not configured for this build. Install the configured CertiDesk app.")
    )

    private suspend fun email(portal: Portal, identifier: String): String {
        val value = identifier.trim()
        return if (portal == Portal.SuperAdmin) value else
            api.resolve(IdentifierRequestDto(portal.wire, value)).data?.authEmail
                ?: error("Could not resolve the login identifier.")
    }

    suspend fun restore(): UserDto? {
        if (!cookies.hasSession()) return null
        return try {
            api.session().data?.user
        } catch (e: HttpException) {
            if (e.code() == 401 || e.code() == 403) {
                withContext(Dispatchers.IO) { cookies.clear() }
                null
            } else throw e
        }
    }

    suspend fun login(portal: Portal, identifier: String, password: String, code: String): UserDto {
        val firebase = auth()
        return try {
            val account = firebase.signInWithEmailAndPassword(email(portal, identifier), password).await().user
                ?: error("Sign-in did not return an account.")
            val token = account.getIdToken(true).await().token ?: error("Could not verify sign-in.")
            val user = api.establish(SessionRequestDto(token, portal.wire, code.takeIf { portal == Portal.SuperAdmin }))
                .data?.user ?: error("Could not establish a CertiDesk session.")
            check(portal.accepts(user.role) && cookies.hasSession()) { "CertiDesk did not issue a valid device session." }
            user
        } catch (failure: Exception) {
            withContext(NonCancellable + Dispatchers.IO) { cookies.clear() }
            throw failure
        } finally {
            firebase.signOut()
        }
    }

    suspend fun reset(portal: Portal, identifier: String) {
        auth().sendPasswordResetEmail(email(portal, identifier)).await()
    }

    suspend fun changePassword(user: UserDto, password: String) {
        when (user.role) {
            "student" -> api.changeStudentPassword(PasswordDto(password))
            "staff", "institute_admin" -> api.changeInstitutePassword(PasswordDto(password))
            else -> error("Use your administrator account recovery process.")
        }
        // Student password change already revokes its session server-side.
        logout()
    }

    suspend fun overview() = api.overview().data ?: error("No overview was returned.")

    suspend fun logout() {
        try {
            api.logout()
        } finally {
            withContext(NonCancellable + Dispatchers.IO) { cookies.clear() }
        }
    }
}

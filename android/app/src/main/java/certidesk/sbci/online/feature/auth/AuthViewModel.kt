package certidesk.sbci.online.feature.auth

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import certidesk.sbci.online.core.network.OverviewDto
import certidesk.sbci.online.core.network.UserDto
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import retrofit2.HttpException
import java.io.IOException
import javax.inject.Inject

data class AppState(
    val user: UserDto? = null,
    val overview: OverviewDto? = null,
    val busy: Boolean = false,
    val restoring: Boolean = true,
    val message: String? = null,
)

@HiltViewModel
class AuthViewModel @Inject constructor(private val repository: SessionRepository) : ViewModel() {
    private val mutableState = MutableStateFlow(AppState())
    val state = mutableState.asStateFlow()

    init { restore() }

    fun restore() = execute {
        val user = repository.restore()
        mutableState.update { it.copy(user = user) }
        if (user != null && !user.mustChangePassword) fetchOverview()
    }

    fun login(portal: Portal, identifier: String, password: String, code: String) = execute {
        val user = repository.login(portal, identifier, password, code)
        mutableState.update { it.copy(user = user, overview = null) }
        if (!user.mustChangePassword) fetchOverview()
    }

    fun refresh() = execute { fetchOverview() }

    private suspend fun fetchOverview() {
        try {
            val overview = repository.overview()
            mutableState.update { it.copy(overview = overview) }
        } catch (e: HttpException) {
            if (e.code() == 401) {
                repository.restore()
                mutableState.update { it.copy(user = null, overview = null, message = "Session expired. Sign in again.") }
            } else throw e
        }
    }

    fun reset(portal: Portal, identifier: String) = execute {
        // Avoid exposing Firebase's account-existence errors in this screen.
        try { repository.reset(portal, identifier) }
        catch (e: CancellationException) { throw e }
        catch (e: IOException) { throw e }
        catch (_: Exception) { }
        mutableState.update { it.copy(message = "If the account supports email recovery, check your inbox. Students without an email inbox can contact their institute.") }
    }

    fun changePassword(password: String) = execute {
        val user = mutableState.value.user ?: return@execute
        try {
            repository.changePassword(user, password)
            mutableState.update { it.copy(user = null, overview = null, message = "Password updated. Sign in again.") }
        } catch (e: HttpException) {
            if (e.code() == 401) mutableState.update { it.copy(user = null, overview = null) }
            throw e
        }
    }

    fun logout() = execute {
        try { repository.logout() }
        catch (e: CancellationException) { throw e }
        catch (_: Exception) { mutableState.update { it.copy(message = "Signed out on this device. Server revocation could not be confirmed.") } }
        finally { mutableState.update { it.copy(user = null, overview = null) } }
    }

    private fun execute(operation: suspend () -> Unit) {
        if (mutableState.value.busy) return
        mutableState.update { it.copy(busy = true, message = null) }
        viewModelScope.launch {
            try { operation() }
            catch (e: CancellationException) { throw e }
            catch (e: Exception) { mutableState.update { it.copy(message = messageFor(e)) } }
            finally { mutableState.update { it.copy(busy = false, restoring = false) } }
        }
    }

    private fun messageFor(error: Exception): String = when (error) {
        is IOException -> "Could not reach CertiDesk. Check your connection and try again."
        is HttpException -> when (error.code()) {
            401, 403 -> "CertiDesk denied access. Verify your credentials and portal."
            429 -> "Too many attempts. Wait a few minutes before retrying."
            404 -> "This service is unavailable on the connected backend."
            else -> "CertiDesk could not complete the request. Try again."
        }
        is IllegalStateException -> error.message ?: "CertiDesk could not complete sign-in."
        else -> "Sign-in could not be completed. Check your credentials and try again."
    }
}

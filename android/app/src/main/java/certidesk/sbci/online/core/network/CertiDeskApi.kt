package certidesk.sbci.online.core.network

import certidesk.sbci.online.BuildConfig
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import javax.inject.Singleton

data class EnvelopeDto<T>(val data: T?)
data class IdentifierRequestDto(val portal: String, val identifier: String)
data class IdentifierDto(val authEmail: String)
data class SessionRequestDto(val idToken: String, val portal: String, val secretCode: String?)
data class UserDto(val role: String, val mustChangePassword: Boolean, val email: String?)
data class PasswordDto(val newPassword: String)
data class SessionDto(val user: UserDto)
data class OverviewDto(val title: String, val subtitle: String, val metrics: List<MetricDto>)
data class MetricDto(val label: String, val value: String)

interface CertiDeskApi {
    @POST("api/auth/resolve-identifier")
    suspend fun resolve(@Body request: IdentifierRequestDto): EnvelopeDto<IdentifierDto>
    @POST("api/auth/session")
    suspend fun establish(@Body request: SessionRequestDto): EnvelopeDto<SessionDto>
    @GET("api/auth/session")
    suspend fun session(): EnvelopeDto<SessionDto>
    @POST("api/auth/logout")
    suspend fun logout()
    @POST("api/student/change-password")
    suspend fun changeStudentPassword(@Body request: PasswordDto)
    @POST("api/institute/change-password")
    suspend fun changeInstitutePassword(@Body request: PasswordDto)
    @GET("api/mobile/v1/overview")
    suspend fun overview(): EnvelopeDto<OverviewDto>
}

@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {
    @Provides @Singleton
    fun api(cookies: SecureSessionCookies): CertiDeskApi {
        val client = OkHttpClient.Builder()
            .cookieJar(cookies)
            .followRedirects(false)
            .retryOnConnectionFailure(false)
            .addInterceptor { chain ->
                chain.proceed(chain.request().newBuilder().header("Accept", "application/json").build())
            }.build()
        return Retrofit.Builder().baseUrl(BuildConfig.API_BASE_URL).client(client)
            .addConverterFactory(GsonConverterFactory.create()).build().create(CertiDeskApi::class.java)
    }
}


package certidesk.sbci.online

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import certidesk.sbci.online.feature.auth.AppState
import certidesk.sbci.online.feature.auth.AuthViewModel
import certidesk.sbci.online.feature.auth.Portal
import dagger.hilt.android.AndroidEntryPoint

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val model = ViewModelProvider(this)[AuthViewModel::class.java]
        setContent {
            val state by model.state.collectAsStateWithLifecycle()
            val colors = if (isSystemInDarkTheme()) darkColorScheme(primary = Color(0xffb7c5ff))
            else lightColorScheme(primary = Color(0xff144dd8))
            MaterialTheme(colorScheme = colors) {
                when {
                    state.restoring -> Scaffold { padding ->
                        Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator()
                        }
                    }
                    state.user == null -> SignIn(state, model)
                    state.user?.mustChangePassword == true -> PasswordChange(state, model)
                    else -> PortalHome(state, model)
                }
            }
        }
    }
}

@Composable
private fun CenteredForm(content: @Composable () -> Unit) {
    Scaffold { padding ->
        LazyColumn(
            Modifier.fillMaxSize().padding(padding).imePadding(),
            contentPadding = PaddingValues(24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            item {
                Column(
                    Modifier.widthIn(max = 460.dp).fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) { content() }
            }
        }
    }
}

@Composable
private fun SignIn(state: AppState, model: AuthViewModel) = CenteredForm {
    var portal by rememberSaveable { mutableStateOf(Portal.Institute) }
    var identifier by rememberSaveable { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    Text("CertiDesk", style = MaterialTheme.typography.displaySmall)
    Text("Sign in to your portal", style = MaterialTheme.typography.titleMedium)
    Portal.entries.forEach { option ->
        FilterChip(selected = option == portal, onClick = { portal = option; identifier = ""; password = ""; code = "" },
            label = { Text(option.label) }, enabled = !state.busy)
    }
    OutlinedTextField(
        value = identifier, onValueChange = { identifier = it },
        label = { Text(when (portal) {
            Portal.Institute -> "Institute ID, email or mobile"
            Portal.Student -> "Student ID"
            Portal.SuperAdmin -> "Registered email"
        }) }, singleLine = true, modifier = Modifier.fillMaxWidth().testTag("identifier"),
        enabled = !state.busy,
    )
    SecretField(password, { password = it }, "Password", !state.busy)
    if (portal == Portal.SuperAdmin) SecretField(code, { code = it }, "Administrator secret code", !state.busy)
    Button(onClick = {
        model.login(portal, identifier, password, code)
        password = ""
        code = ""
    }, enabled = !state.busy && identifier.trim().length >= 3 && password.isNotEmpty() &&
        (portal != Portal.SuperAdmin || code.isNotBlank()), modifier = Modifier.fillMaxWidth()) {
        Text(if (state.busy) "Signing in…" else "Sign in")
    }
    TextButton(onClick = { model.reset(portal, identifier) }, enabled = !state.busy && identifier.trim().length >= 3) {
        Text("Reset password")
    }
    if (!state.busy) TextButton(onClick = model::restore) { Text("Check existing session") }
    state.message?.let { Text(it) }
}

@Composable
private fun SecretField(value: String, change: (String) -> Unit, label: String, enabled: Boolean) {
    OutlinedTextField(
        value = value, onValueChange = change, label = { Text(label) },
        singleLine = true, modifier = Modifier.fillMaxWidth(), enabled = enabled,
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
    )
}

@Composable
private fun PasswordChange(state: AppState, model: AuthViewModel) = CenteredForm {
    var password by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    Text("Set a new password", style = MaterialTheme.typography.headlineMedium)
    Text("Your account requires a password change before you can continue.")
    if (state.user?.role != "super_admin") {
        SecretField(password, { password = it }, "New password", !state.busy)
        SecretField(confirm, { confirm = it }, "Confirm new password", !state.busy)
        Button(onClick = {
            model.changePassword(password)
            password = ""; confirm = ""
        }, enabled = !state.busy && password.length in 8..100 && password == confirm) {
            Text("Save password")
        }
    } else {
        Text("Contact your platform administrator to recover this account.")
    }
    TextButton(onClick = model::logout, enabled = !state.busy) { Text("Sign out") }
    state.message?.let { Text(it) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PortalHome(state: AppState, model: AuthViewModel) {
    val nav = rememberNavController()
    val backStack by nav.currentBackStackEntryAsState()
    val role = Portal.entries.firstOrNull { state.user?.role?.let(it::accepts) == true }?.label ?: "CertiDesk"
    val destinations = listOf("overview" to "Overview", "account" to "Account")
    Scaffold(
        topBar = { TopAppBar(title = { Text(role) }) },
        bottomBar = {
            NavigationBar {
                destinations.forEach { (route, label) ->
                    NavigationBarItem(
                        selected = backStack?.destination?.route == route,
                        onClick = {
                            nav.navigate(route) {
                                popUpTo("overview") { saveState = true }
                                launchSingleTop = true
                                restoreState = true
                            }
                        },
                        icon = { Text(if (route == "overview") "▦" else "●") },
                        label = { Text(label) },
                    )
                }
            }
        },
    ) { padding ->
        NavHost(nav, startDestination = "overview", modifier = Modifier.padding(padding)) {
            composable("overview") {
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(20.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    item {
                        Column(Modifier.widthIn(max = 680.dp).fillMaxWidth()) {
                            Text(state.overview?.title ?: "Overview", style = MaterialTheme.typography.headlineMedium)
                            state.overview?.subtitle?.let { Text(it, style = MaterialTheme.typography.bodyLarge) }
                            TextButton(onClick = model::refresh, enabled = !state.busy) { Text("Refresh overview") }
                            if (state.busy) CircularProgressIndicator()
                            state.message?.let { Text(it) }
                            if (!state.busy && state.overview?.metrics?.isEmpty() == true) Text("No dashboard metrics are available for this role.")
                        }
                    }
                    items(state.overview?.metrics.orEmpty()) { metric ->
                        Card(Modifier.widthIn(max = 680.dp).fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(metric.label, style = MaterialTheme.typography.labelLarge)
                                Text(metric.value, style = MaterialTheme.typography.titleLarge)
                            }
                        }
                    }
                }
            }
            composable("account") {
                Column(Modifier.fillMaxSize().padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Account", style = MaterialTheme.typography.headlineMedium)
                    state.user?.email?.let { Text(it) }
                    Text(role)
                    Button(onClick = model::logout, enabled = !state.busy) { Text("Sign out") }
                }
            }
        }
    }
}

package app.hypersynced.android

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val store = SecureStore(applicationContext)
        val api = HyperSyncedApi(store)
        setContent {
            HyperSyncedScreen(api)
        }
    }
}

@androidx.compose.runtime.Composable
private fun HyperSyncedScreen(api: HyperSyncedApi) {
    val scope = rememberCoroutineScope()
    var username by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var rememberMe by remember { mutableStateOf(true) }
    var creatingAccount by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(true) }
    var message by remember { mutableStateOf<String?>(null) }
    var user by remember { mutableStateOf<SignedInUser?>(null) }

    LaunchedEffect(Unit) {
        runCatching { api.restoreSession() }
            .onSuccess { user = it }
            .onFailure { message = it.message }
        busy = false
    }

    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Color(0xFF55B8FF),
            background = Color(0xFF061827),
            surface = Color(0xFF0B2A40),
        ),
    ) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = Color(0xFF061827),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color(0xFF061827))
                    .padding(24.dp),
                contentAlignment = Alignment.Center,
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center,
                ) {
                    Text(
                        text = "HYPERSYNCED",
                        color = Color(0xFFEAF6FF),
                        fontSize = 28.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 3.sp,
                    )
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = "Your music. In sync.",
                        color = Color(0xFF9AB6C9),
                        fontSize = 14.sp,
                    )
                    Spacer(Modifier.height(28.dp))

                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(18.dp),
                        color = Color(0xFF0B2A40),
                    ) {
                        Column(
                            modifier = Modifier.padding(22.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            if (busy) {
                                CircularProgressIndicator(color = Color(0xFF55B8FF))
                            } else if (user != null) {
                                Text(
                                    "Welcome back, ${user!!.displayName}",
                                    color = Color.White,
                                    fontSize = 22.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                Text(
                                    "You're signed in to your HyperSynced account.",
                                    color = Color(0xFFB8CDDB),
                                )
                                Button(
                                    onClick = {
                                        scope.launch {
                                            api.signOut()
                                            user = null
                                            message = "You have been signed out."
                                        }
                                    },
                                    modifier = Modifier.fillMaxWidth(),
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = Color(0xFF0878B9),
                                    ),
                                ) {
                                    Text("Sign out")
                                }
                            } else {
                                Text(
                                    if (creatingAccount) "Create your account" else "Sign in",
                                    color = Color.White,
                                    fontSize = 22.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                OutlinedTextField(
                                    value = username,
                                    onValueChange = { username = it },
                                    label = { Text("Username or email") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                                if (creatingAccount) {
                                    OutlinedTextField(
                                        value = email,
                                        onValueChange = { email = it },
                                        label = { Text("Email address") },
                                        singleLine = true,
                                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                                        modifier = Modifier.fillMaxWidth(),
                                    )
                                }
                                OutlinedTextField(
                                    value = password,
                                    onValueChange = { password = it },
                                    label = { Text("Password") },
                                    singleLine = true,
                                    visualTransformation = PasswordVisualTransformation(),
                                    modifier = Modifier.fillMaxWidth(),
                                )
                                androidx.compose.foundation.layout.Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Checkbox(
                                        checked = rememberMe,
                                        onCheckedChange = { rememberMe = it },
                                    )
                                    Text("Keep me signed in", color = Color(0xFFB8CDDB))
                                }
                                if (!message.isNullOrBlank()) {
                                    Text(message!!, color = Color(0xFFFFB4A9))
                                }
                                Button(
                                    onClick = {
                                        message = null
                                        busy = true
                                        scope.launch {
                                            runCatching {
                                                if (creatingAccount) {
                                                    api.register(username, email, password, rememberMe)
                                                } else {
                                                    api.signIn(username, password, rememberMe)
                                                }
                                            }.onSuccess {
                                                user = it
                                                password = ""
                                            }.onFailure {
                                                message = it.message ?: "Unable to connect to HyperSynced."
                                            }
                                            busy = false
                                        }
                                    },
                                    enabled = !busy &&
                                        username.isNotBlank() &&
                                        password.isNotBlank() &&
                                        (!creatingAccount || email.isNotBlank()),
                                    modifier = Modifier.fillMaxWidth(),
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = Color(0xFF0878B9),
                                    ),
                                ) {
                                    Text(if (creatingAccount) "Create account" else "Sign in")
                                }
                                TextButton(
                                    onClick = {
                                        creatingAccount = !creatingAccount
                                        message = null
                                    },
                                    modifier = Modifier.align(Alignment.CenterHorizontally),
                                ) {
                                    Text(
                                        if (creatingAccount) "Already have an account? Sign in"
                                        else "New to HyperSynced? Create an account",
                                        color = Color(0xFF79C8FF),
                                    )
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(18.dp))
                    Text(
                        "Native Android foundation · Connected to HyperSynced",
                        color = Color(0xFF7694A8),
                        fontSize = 11.sp,
                    )
                }
            }
        }
    }
}

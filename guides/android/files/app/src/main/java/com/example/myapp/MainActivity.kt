package com.example.myapp

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.pontive.android.AuthState
import com.pontive.android.Pontive
import com.pontive.android.PontiveException
import com.pontive.android.SignInOptions
import com.pontive.android.WebAuthException
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val pontive = Auth.pontive(this)
        setContent {
            MaterialTheme {
                Scaffold(modifier = Modifier.fillMaxSize()) { padding ->
                    Account(pontive, this, Modifier.padding(padding))
                }
            }
        }
    }
}

@Composable
fun Account(pontive: Pontive, activity: ComponentActivity, modifier: Modifier = Modifier) {
    // The signed-in user, kept up to date: after a sign-in, a sign-out, or a
    // session that ended on the server.
    val state by pontive.state.collectAsState()
    var failure by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    // Opens the sign-in or sign-out page in the browser.
    fun run(action: suspend () -> Unit) {
        failure = null
        scope.launch {
            try {
                action()
            } catch (_: WebAuthException.UserCancelled) {
                // The user closed the page: nothing to say.
            } catch (e: PontiveException) {
                failure = e.message
            }
        }
    }

    Column(
        modifier = modifier.fillMaxSize().padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        when (val current = state) {
            AuthState.Loading -> CircularProgressIndicator()
            is AuthState.SignedIn -> {
                Text("Signed in as ${current.user.email ?: current.user.id}")
                Button(onClick = { run { pontive.signOut(activity) } }) { Text("Sign out") }
            }
            AuthState.SignedOut -> {
                Button(onClick = { run { pontive.signIn(activity) } }) { Text("Sign in") }
                Button(onClick = { run { pontive.signIn(activity, SignInOptions(prompt = "create")) } }) { Text("Sign up") }
            }
        }
        failure?.let { Text(it, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center) }
    }
}

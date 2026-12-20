package com.example.myapp

import android.content.Context
import com.pontive.android.Configuration
import com.pontive.android.Pontive

/**
 * One Pontive for the whole app, made on first use. res/values/pontive.xml
 * holds the instance's issuer, this app's client ID and its redirect URI.
 */
object Auth {
    private var pontive: Pontive? = null

    @Synchronized
    fun pontive(context: Context): Pontive =
        pontive ?: Pontive(context.applicationContext, Configuration.fromResources(context)).also { pontive = it }
}

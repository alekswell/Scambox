package ru.scambox.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.system.Os
import java.io.File

/** Запускает игровой сервер (тот же server.js, что и на ПК) внутри телефона. */
class HostService : Service() {

    external fun startNodeWithArguments(arguments: Array<String>): Int

    companion object {
        @Volatile var running = false
        private var started = false

        init {
            System.loadLibrary("native-lib")
            System.loadLibrary("node")
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        showNotification()
        if (!started) {
            started = true
            val dir = File(filesDir, "server")
            Thread {
                try {
                    dir.deleteRecursively()
                    copyAsset("server", dir)
                    Os.setenv("PORT", "3000", true)
                    Os.setenv("SCAMBOX_IP", Net.localIps().joinToString(","), true)
                    running = true
                    startNodeWithArguments(arrayOf("node", File(dir, "server.js").absolutePath))
                } catch (e: Throwable) {
                    android.util.Log.e("SCAMBOX", "server failed", e)
                }
                running = false
            }.start()
        }
        return START_STICKY
    }

    private fun copyAsset(path: String, dest: File) {
        val list = assets.list(path) ?: emptyArray()
        if (list.isEmpty()) {
            dest.parentFile?.mkdirs()
            assets.open(path).use { i -> dest.outputStream().use { o -> i.copyTo(o) } }
        } else {
            dest.mkdirs()
            for (n in list) copyAsset("$path/$n", File(dest, n))
        }
    }

    private fun showNotification() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val b: Notification.Builder
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(NotificationChannel("host", "SCAMBOX хозяин", NotificationManager.IMPORTANCE_LOW))
            b = Notification.Builder(this, "host")
        } else {
            @Suppress("DEPRECATION")
            b = Notification.Builder(this)
        }
        val n = b.setContentTitle("SCAMBOX: идёт игра")
            .setContentText("Телефон работает как сервер игры")
            .setSmallIcon(R.drawable.ic_launcher)
            .setOngoing(true)
            .build()
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(1, n)
        }
    }
}

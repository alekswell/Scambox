package ru.scambox.app

import java.net.Inet4Address
import java.net.NetworkInterface

object Net {
    /** Все локальные IPv4-адреса (Wi-Fi и точка доступа первыми). */
    fun localIps(): List<String> {
        val found = ArrayList<Pair<Int, String>>()
        try {
            for (ni in NetworkInterface.getNetworkInterfaces()) {
                if (!ni.isUp || ni.isLoopback) continue
                val n = ni.name.lowercase()
                val rank = when {
                    n.startsWith("wlan") || n.startsWith("ap") || n.startsWith("swlan") || n.startsWith("eth") -> 0
                    else -> 1
                }
                for (a in ni.inetAddresses) {
                    if (a is Inet4Address && !a.isLoopbackAddress && a.isSiteLocalAddress) {
                        found.add(rank to (a.hostAddress ?: continue))
                    }
                }
            }
        } catch (_: Exception) {
        }
        return found.sortedBy { it.first }.map { it.second }
    }
}

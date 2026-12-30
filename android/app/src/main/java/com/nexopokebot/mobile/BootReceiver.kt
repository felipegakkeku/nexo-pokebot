// SPDX-License-Identifier: AGPL-3.0-only
package com.nexopokebot.mobile

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Religa os avisos quando o celular reinicia ou o app é atualizado, e o farm deste celular quando foi a
 * atualização que o parou. Os dois eventos podem iniciar serviço em primeiro plano mesmo no Android 12 ou mais
 * novo. Ao subir o targetSdk para 35, o tipo dataSync deixa de poder nascer no BOOT_COMPLETED e precisa ser revisto.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED -> {
                AppUpdater.onBoot(context)
                NexoPushService.startIfConfigured(context)
            }
            Intent.ACTION_MY_PACKAGE_REPLACED -> {
                NexoPushService.startIfConfigured(context)
                AppUpdater.onAppReplaced(context)
            }
        }
    }
}

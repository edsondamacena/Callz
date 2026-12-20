package net.ddns.opencall;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;

import androidx.core.app.NotificationCompat;

/**
 * Result of a self-update. Android 12+ installs it with no question (the app is
 * updating itself); older versions, or when the system insists, show the usual
 * "Update this app?" screen. Once the new version is in place, it is reopened.
 */
public class UpdateReceiver extends BroadcastReceiver {
    static final String ACTION_STATUS = "net.ddns.opencall.UPDATE_STATUS";
    private static final String CHANNEL = "update";

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) {
            reopen(ctx);
            return;
        }
        if (!ACTION_STATUS.equals(intent.getAction())) return;
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try { ctx.startActivity(confirm); } catch (Exception ignored) { }
            }
        }
    }

    // Starting an activity from the background is often blocked, so a
    // notification is posted too: one tap opens the updated app.
    private static void reopen(Context ctx) {
        Intent open = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try { ctx.startActivity(open); } catch (Exception ignored) { }
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Atualizações", NotificationManager.IMPORTANCE_DEFAULT));
        }
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_call)
                .setContentTitle("OpenCall atualizado")
                .setContentText("Toque para abrir.")
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build();
        try { nm.notify(2, n); } catch (SecurityException ignored) { }
    }
}

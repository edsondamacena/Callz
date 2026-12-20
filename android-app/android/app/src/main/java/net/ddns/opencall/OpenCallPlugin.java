package net.ddns.opencall;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.app.PendingIntent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.List;

/**
 * Called by the web app (window.Capacitor.Plugins.OpenCall) when a call starts
 * and ends: runs the background service and routes audio to the loudspeaker
 * unless a headset is connected (WebView calls otherwise default to the earpiece).
 * Also reports the installed version and installs app updates from the server.
 */
@CapacitorPlugin(name = "OpenCall")
public class OpenCallPlugin extends Plugin {
    private AudioManager audio;
    private boolean inCall = false;

    private final AudioDeviceCallback deviceWatch = new AudioDeviceCallback() {
        @Override public void onAudioDevicesAdded(AudioDeviceInfo[] added) { if (inCall) route(); }
        @Override public void onAudioDevicesRemoved(AudioDeviceInfo[] removed) { if (inCall) route(); }
    };

    @Override
    public void load() {
        audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
    }

    @PluginMethod
    public void callStarted(PluginCall call) {
        String room = call.getString("room", "");
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(getContext(),
                Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED && getActivity() != null) {
            ActivityCompat.requestPermissions(getActivity(), new String[]{Manifest.permission.POST_NOTIFICATIONS}, 4711);
        }
        CallService.start(getContext(), room);
        if (!inCall) {
            inCall = true;
            audio.setMode(AudioManager.MODE_IN_COMMUNICATION);
            audio.registerAudioDeviceCallback(deviceWatch, null);
        }
        route();
        call.resolve();
    }

    @PluginMethod
    public void callEnded(PluginCall call) {
        CallService.stop(getContext());
        if (inCall) {
            inCall = false;
            audio.unregisterAudioDeviceCallback(deviceWatch);
            if (Build.VERSION.SDK_INT >= 31) audio.clearCommunicationDevice();
            else audio.setSpeakerphoneOn(false);
            audio.setMode(AudioManager.MODE_NORMAL);
        }
        call.resolve();
    }

    // Installers only ever come from our own server.
    private static final String UPDATES = "https://opencall.ddns.net/downloads/";

    @PluginMethod
    public void appInfo(PluginCall call) {
        try {
            PackageInfo pi = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            JSObject r = new JSObject();
            r.put("code", Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode);
            r.put("name", pi.versionName);
            call.resolve(r);
        } catch (PackageManager.NameNotFoundException e) {
            call.reject(e.getMessage());
        }
    }

    /** Whether the app may install its own updates (the one-time "install apps" permission). */
    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject r = new JSObject();
        r.put("allowed", Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls());
        r.put("silent", Build.VERSION.SDK_INT >= 31);
        call.resolve(r);
    }

    /**
     * Downloads the new APK and installs it. On Android 12+ that needs no tap:
     * an app updating itself is allowed to skip the confirmation. The app closes
     * while it is replaced and reopens (UpdateReceiver).
     */
    @PluginMethod
    public void installUpdate(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || !url.startsWith(UPDATES) || url.contains("..")) {
            call.reject("Endereço de atualização inválido.");
            return;
        }
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= 26 && !ctx.getPackageManager().canRequestPackageInstalls()) {
            Intent allow = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.getPackageName()))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(allow);
            call.reject("Permita que o OpenCall instale apps e toque em Atualizar de novo.");
            return;
        }
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                File dir = new File(ctx.getCacheDir(), "update");
                if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("sem espaço");
                File apk = new File(dir, "OpenCall.apk");
                c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                if (c.getResponseCode() != 200) throw new IOException("servidor respondeu " + c.getResponseCode());
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(apk)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
                PackageInstaller installer = ctx.getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(ctx.getPackageName());
                if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                int id = installer.createSession(params);
                try (PackageInstaller.Session session = installer.openSession(id)) {
                    try (InputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("base.apk", 0, apk.length())) {
                        byte[] buf = new byte[64 * 1024];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                        session.fsync(out);
                    }
                    Intent status = new Intent(ctx, UpdateReceiver.class).setAction(UpdateReceiver.ACTION_STATUS);
                    // Mutable: the installer adds the result to it.
                    int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
                    PendingIntent pi = PendingIntent.getBroadcast(ctx, id, status, flags);
                    call.resolve();
                    session.commit(pi.getIntentSender());
                }
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "falha no download");
            } finally {
                if (c != null) c.disconnect();
            }
        }).start();
    }

    private static boolean isHeadset(int type) {
        switch (type) {
            case AudioDeviceInfo.TYPE_WIRED_HEADSET:
            case AudioDeviceInfo.TYPE_WIRED_HEADPHONES:
            case AudioDeviceInfo.TYPE_BLUETOOTH_SCO:
            case AudioDeviceInfo.TYPE_USB_HEADSET:
            case AudioDeviceInfo.TYPE_USB_DEVICE:
                return true;
            default:
                return Build.VERSION.SDK_INT >= 31 && (type == AudioDeviceInfo.TYPE_BLE_HEADSET || type == AudioDeviceInfo.TYPE_BLE_SPEAKER);
        }
    }

    // Headset if there is one, otherwise the loudspeaker.
    private void route() {
        if (Build.VERSION.SDK_INT >= 31) {
            List<AudioDeviceInfo> devs = audio.getAvailableCommunicationDevices();
            AudioDeviceInfo pick = null;
            for (AudioDeviceInfo d : devs) if (isHeadset(d.getType())) { pick = d; break; }
            if (pick == null) for (AudioDeviceInfo d : devs) if (d.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) { pick = d; break; }
            if (pick != null) audio.setCommunicationDevice(pick);
        } else {
            boolean headset = false;
            for (AudioDeviceInfo d : audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) if (isHeadset(d.getType())) headset = true;
            if (headset && audio.isBluetoothScoAvailableOffCall()) audio.startBluetoothSco();
            audio.setSpeakerphoneOn(!headset);
        }
    }

    @Override
    protected void handleOnDestroy() {
        CallService.stop(getContext());
        if (inCall) {
            audio.unregisterAudioDeviceCallback(deviceWatch);
            audio.setMode(AudioManager.MODE_NORMAL);
        }
    }
}

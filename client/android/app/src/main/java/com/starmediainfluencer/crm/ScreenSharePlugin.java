package com.starmediainfluencer.crm;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.view.WindowManager;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Bridges Android MediaProjection screen capture into the Capacitor WebView.
 * WebRTC cannot use getDisplayMedia inside Android WebView — this plugin feeds
 * JPEG frames to JS, which rebuilds a MediaStream via canvas.captureStream().
 */
@CapacitorPlugin(
    name = "ScreenShare",
    permissions = {
        @Permission(
            strings = { Manifest.permission.POST_NOTIFICATIONS },
            alias = "notifications"
        ),
        @Permission(
            strings = { Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO },
            alias = "av"
        )
    }
)
public class ScreenSharePlugin extends Plugin {

    private PluginCall pendingStartCall;
    private boolean sharing;

    @Override
    public void load() {
        ScreenShareService.setFrameListener(
            new ScreenShareService.FrameListener() {
                @Override
                public void onFrame(String dataUrl) {
                    JSObject data = new JSObject();
                    data.put("dataUrl", dataUrl);
                    notifyListeners("frame", data);
                }

                @Override
                public void onStopped() {
                    sharing = false;
                    notifyListeners("stopped", new JSObject());
                }
            }
        );
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("available", true);
        ret.put("platform", "android");
        call.resolve(ret);
    }

    @PluginMethod
    public void ensureAvPermissions(PluginCall call) {
        if (getPermissionState("av") == com.getcapacitor.PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("camera", true);
            ret.put("microphone", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("av", call, "avPermsCallback");
    }

    @PermissionCallback
    private void avPermsCallback(PluginCall call) {
        boolean camera =
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED;
        boolean mic =
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED;
        JSObject ret = new JSObject();
        ret.put("camera", camera);
        ret.put("microphone", mic);
        if (camera || mic) {
            call.resolve(ret);
        } else {
            call.reject("Camera / microphone permission denied");
        }
    }

    @PluginMethod
    public void setKeepAwake(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled", true);
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        activity.runOnUiThread(() -> {
            if (Boolean.TRUE.equals(enabled)) {
                activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (sharing) {
            call.resolve();
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (getPermissionState("notifications") != com.getcapacitor.PermissionState.GRANTED) {
                pendingStartCall = call;
                requestPermissionForAlias("notifications", call, "notifPermsThenStart");
                return;
            }
        }

        launchCaptureIntent(call);
    }

    @PermissionCallback
    private void notifPermsThenStart(PluginCall call) {
        // Notifications are preferred for the FGS banner; continue even if denied.
        launchCaptureIntent(call);
    }

    private void launchCaptureIntent(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        MediaProjectionManager manager =
            (MediaProjectionManager) activity.getSystemService(Activity.MEDIA_PROJECTION_SERVICE);
        if (manager == null) {
            call.reject("Screen capture is not supported on this device");
            return;
        }
        pendingStartCall = call;
        Intent intent = manager.createScreenCaptureIntent();
        startActivityForResult(call, intent, "onCapturePermissionResult");
    }

    @ActivityCallback
    private void onCapturePermissionResult(PluginCall call, ActivityResult result) {
        PluginCall active = call != null ? call : pendingStartCall;
        pendingStartCall = null;

        if (active == null) return;

        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            active.reject("Screen share permission denied");
            return;
        }

        Intent serviceIntent = new Intent(getContext(), ScreenShareService.class);
        serviceIntent.setAction(ScreenShareService.ACTION_START);
        serviceIntent.putExtra(ScreenShareService.EXTRA_RESULT_CODE, result.getResultCode());
        serviceIntent.putExtra(ScreenShareService.EXTRA_RESULT_DATA, result.getData());

        try {
            ContextCompat.startForegroundService(getContext(), serviceIntent);
            sharing = true;
            active.resolve();
        } catch (Exception e) {
            sharing = false;
            active.reject("Could not start screen share: " + e.getMessage());
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Intent serviceIntent = new Intent(getContext(), ScreenShareService.class);
        serviceIntent.setAction(ScreenShareService.ACTION_STOP);
        try {
            getContext().startService(serviceIntent);
        } catch (Exception ignored) {}
        getContext().stopService(new Intent(getContext(), ScreenShareService.class));
        sharing = false;
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        if (sharing) {
            try {
                Intent serviceIntent = new Intent(getContext(), ScreenShareService.class);
                serviceIntent.setAction(ScreenShareService.ACTION_STOP);
                getContext().startService(serviceIntent);
                getContext().stopService(new Intent(getContext(), ScreenShareService.class));
            } catch (Exception ignored) {}
            sharing = false;
        }
        super.handleOnDestroy();
    }
}

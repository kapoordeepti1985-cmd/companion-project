package com.merasaathi.app;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;

/** What the website uses to switch on alerts for new requests: web/companion/src/helpers/alerts.js. */
@CapacitorPlugin(name = "JobAlerts", permissions = @Permission(alias = "alerts", strings = { Manifest.permission.POST_NOTIFICATIONS }))
public class JobAlerts extends Plugin {
    private static JobAlerts page;

    @Override
    public void load() {
        page = this;
        AlertService.channels(getContext());
    }

    @Override
    protected void handleOnDestroy() {
        if (page == this) page = null;
    }

    /** The app is open in front of them: the page itself shows the request and rings. */
    static void tellPage() {
        JobAlerts p = page;
        if (p != null) p.notifyListeners("request", new JSObject());
    }

    /** granted, denied, prompt, or unavailable: no Firebase project yet (res/values/firebase.xml). */
    private String state() {
        if (FirebaseApp.getApps(getContext()).isEmpty()) return "unavailable";
        if (NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) return "granted";
        if (Build.VERSION.SDK_INT < 33) return "denied";
        PermissionState p = getPermissionState("alerts");
        return p == PermissionState.PROMPT || p == PermissionState.PROMPT_WITH_RATIONALE ? "prompt" : "denied";
    }

    @PluginMethod
    public void status(PluginCall call) {
        call.resolve(new JSObject().put("state", state()));
    }

    @PluginMethod
    public void enable(PluginCall call) {
        if (state().equals("prompt")) requestPermissionForAlias("alerts", call, "answered");
        else answered(call);
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        String state = state();
        if (!state.equals("granted")) {
            call.resolve(new JSObject().put("state", state));
            return;
        }
        FirebaseMessaging.getInstance().getToken().addOnCompleteListener((t) -> {
            if (t.isSuccessful()) call.resolve(new JSObject().put("state", state).put("token", t.getResult()));
            else call.reject("This phone can't get alerts right now. Please try again.");
        });
    }

    @PluginMethod
    public void settings(PluginCall call) {
        Intent i = Build.VERSION.SDK_INT >= 26
            ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName())
            : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:" + getContext().getPackageName()));
        getActivity().startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        String tag = call.getString("tag");
        if (tag != null) AlertService.clear(getContext(), tag);
        call.resolve();
    }
}

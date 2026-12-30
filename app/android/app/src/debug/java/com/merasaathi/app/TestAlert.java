package com.merasaathi.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** For tests: shows an alert as if the server had sent it. Not in the app of the store. */
public class TestAlert extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        String tag = i.getStringExtra("tag");
        if (i.getBooleanExtra("over", false)) AlertService.clear(c, tag);
        else AlertService.show(c, tag, i.getStringExtra("title"), i.getStringExtra("body"), i.getBooleanExtra("ring", true));
    }
}

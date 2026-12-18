package id.compass.paliatif;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.speech.RecognizerIntent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

@CapacitorPlugin(
    name = "CompassSpeech",
    permissions = {
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class CompassSpeechPlugin extends Plugin {

    @PluginMethod
    public void listen(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "micPermissionCallback");
            return;
        }
        launchSpeechIntent(call);
    }

    @PermissionCallback
    private void micPermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            launchSpeechIntent(call);
        } else {
            call.reject("Izin mikrofon ditolak. Aktifkan izin Mikrofon untuk COMPASS di Pengaturan HP.");
        }
    }

    private void launchSpeechIntent(PluginCall call) {
        String lang = call.getString("language", "id-ID");
        String prompt = call.getString("prompt", "Ceritakan keluhan pasien...");

        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang);
        intent.putExtra(RecognizerIntent.EXTRA_ONLY_RETURN_LANGUAGE_PREFERENCE, lang);
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, prompt);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);

        try {
            startActivityForResult(call, intent, "speechResultCallback");
        } catch (Exception ex) {
            call.reject("Layanan pengenalan suara Google belum tersedia di HP ini. Silakan ketik singkat keluhan.");
        }
    }

    @ActivityCallback
    private void speechResultCallback(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        JSObject ret = new JSObject();
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            ArrayList<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            String spoken = (matches != null && !matches.isEmpty()) ? matches.get(0) : "";
            ret.put("text", spoken != null ? spoken.trim() : "");
            ret.put("cancelled", false);
            call.resolve(ret);
        } else {
            ret.put("text", "");
            ret.put("cancelled", true);
            call.resolve(ret);
        }
    }
}

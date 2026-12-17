package dev.tvmod.home;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.drawable.Drawable;
import android.media.tv.TvContract;
import android.media.tv.TvInputInfo;
import android.media.tv.TvInputManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Shows the home screen that /tv copied to this app's own folder, and opens apps for it. */
public class MainActivity extends Activity {
	private static final String ORIGIN = "https://tv-mod.invalid/";
	private WebView web;
	private File root;

	@SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
	@Override
	protected void onCreate(Bundle state) {
		super.onCreate(state);
		root = new File(getExternalFilesDir(null), "web");
		web = new WebView(this);
		web.setBackgroundColor(Color.BLACK);
		web.getSettings().setJavaScriptEnabled(true);
		web.getSettings().setDomStorageEnabled(true);
		web.getSettings().setAllowFileAccess(false);
		web.getSettings().setAllowContentAccess(false);
		web.addJavascriptInterface(new Tv(), "AndroidTv");
		web.setWebViewClient(new Pages());
		setContentView(web);
		web.loadUrl(ORIGIN + "index.html");
		TvInputManager manager = (TvInputManager) getSystemService(TV_INPUT_SERVICE);
		if (manager != null) manager.registerCallback(plugs, new Handler(Looper.getMainLooper()));
	}

	// Tells the page when something is plugged in or switched on.
	private final TvInputManager.TvInputCallback plugs = new TvInputManager.TvInputCallback() {
		@Override public void onInputStateChanged(String id, int state) { lookAgain(); }
		@Override public void onInputAdded(String id) { lookAgain(); }
		@Override public void onInputUpdated(String id) { lookAgain(); }
	};

	private void lookAgain() {
		web.evaluateJavascript("window.tvPlugged&&tvPlugged()", null);
	}

	/** Every request is answered from the app's folder. Nothing else can load. */
	private class Pages extends WebViewClient {
		@Override
		public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
			return true;
		}

		@Override
		public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
			Uri url = request.getUrl();
			try {
				if (!url.toString().startsWith(ORIGIN)) throw new IOException("outside the app");
				String path = url.getPath().substring(1);
				if (path.startsWith("icon/")) return reply("image/png", icon(path.substring(5)));
				File file = new File(root, path).getCanonicalFile();
				if (!file.getPath().startsWith(root.getCanonicalPath() + File.separator)) throw new IOException("outside the folder");
				return reply(type(path), new FileInputStream(file));
			} catch (IOException | PackageManager.NameNotFoundException error) {
				String text = request.isForMainFrame() ? "<body style='background:#000;color:#fff;font:32px sans-serif;padding:80px'>Type /tv install on your computer to add your home screen." : "";
				WebResourceResponse missing = reply("text/html", new ByteArrayInputStream(text.getBytes()));
				if (!request.isForMainFrame()) missing.setStatusCodeAndReasonPhrase(404, "Not found");
				return missing;
			}
		}

		// TVs have little memory, so Android may stop the page while an app is open.
		@Override
		public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
			recreate();
			return true;
		}
	}

	private static WebResourceResponse reply(String type, InputStream body) {
		return new WebResourceResponse(type, type.startsWith("text/") || type.endsWith("javascript") ? "utf-8" : null, body);
	}

	private static String type(String path) {
		String end = path.substring(path.lastIndexOf('.') + 1);
		switch (end) {
			case "html": case "css": return "text/" + end;
			case "js": return "application/javascript";
			case "svg": return "image/svg+xml";
			case "jpg": return "image/jpeg";
			case "png": case "webp": case "avif": return "image/" + end;
			case "woff2": case "woff": case "ttf": return "font/" + end;
			default: return "application/octet-stream";
		}
	}

	private InputStream icon(String app) throws PackageManager.NameNotFoundException {
		Drawable icon = getPackageManager().getApplicationIcon(app);
		Bitmap bitmap = Bitmap.createBitmap(144, 144, Bitmap.Config.ARGB_8888);
		icon.setBounds(0, 0, 144, 144);
		icon.draw(new Canvas(bitmap));
		ByteArrayOutputStream out = new ByteArrayOutputStream();
		bitmap.compress(Bitmap.CompressFormat.PNG, 100, out);
		return new ByteArrayInputStream(out.toByteArray());
	}

	private List<TvInputInfo> hdmi() {
		List<TvInputInfo> inputs = new ArrayList<>();
		TvInputManager manager = (TvInputManager) getSystemService(TV_INPUT_SERVICE);
		if (manager == null) return inputs;
		for (TvInputInfo input : manager.getTvInputList())
			if (input.getType() == TvInputInfo.TYPE_HDMI && input.getParentId() == null) inputs.add(input);
		return inputs;
	}

	private String label(TvInputInfo input) {
		CharSequence own = input.loadCustomLabel(this), label = input.loadLabel(this);
		return (own == null ? "" : own + " ") + (label == null ? "" : label);
	}

	/** What the page may ask for. Each returns "" when it worked, or what went wrong. */
	private class Tv {
		@JavascriptInterface
		public String apps() throws JSONException {
			PackageManager packages = getPackageManager();
			JSONArray list = new JSONArray();
			Intent query = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER);
			for (ResolveInfo found : packages.queryIntentActivities(query, 0)) {
				ApplicationInfo app = found.activityInfo.applicationInfo;
				if (app.packageName.equals(getPackageName())) continue;
				list.put(new JSONObject()
					.put("id", app.packageName)
					.put("name", packages.getApplicationLabel(app).toString())
					.put("system", (app.flags & ApplicationInfo.FLAG_SYSTEM) != 0));
			}
			return list.toString();
		}

		@JavascriptInterface
		public String launch(String app) {
			return open(getPackageManager().getLeanbackLaunchIntentForPackage(app));
		}

		@JavascriptInterface
		public String settings() {
			return open(new Intent(Settings.ACTION_SETTINGS));
		}

		/** The TV knows a console's own name when HDMI-CEC is on, such as "PlayStation 5". */
		@JavascriptInterface
		public String inputs() throws JSONException {
			JSONArray list = new JSONArray();
			TvInputManager manager = (TvInputManager) getSystemService(TV_INPUT_SERVICE);
			for (TvInputInfo port : hdmi()) {
				StringBuilder names = new StringBuilder(label(port));
				for (TvInputInfo device : manager.getTvInputList())
					if (port.getId().equals(device.getParentId())) names.append(' ').append(label(device));
				list.put(new JSONObject()
					.put("name", names.toString())
					.put("connected", manager.getInputState(port.getId()) != TvInputManager.INPUT_STATE_DISCONNECTED));
			}
			return list.toString();
		}

		@JavascriptInterface
		public String input(int number) {
			List<TvInputInfo> inputs = hdmi();
			if (number < 1 || number > inputs.size()) return "This HDMI input is no longer available.";
			return open(new Intent(Intent.ACTION_VIEW, TvContract.buildChannelUriForPassthroughInput(inputs.get(number - 1).getId())));
		}
	}

	private String open(Intent intent) {
		if (intent == null) return "This app is no longer on the TV.";
		try {
			startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
			return "";
		} catch (RuntimeException error) {
			return "The TV could not open this.";
		}
	}

	// The remote's keys go to the page directly, because TV browsers disagree on how to report them.
	@Override
	public boolean dispatchKeyEvent(KeyEvent event) {
		int code;
		switch (event.getKeyCode()) {
			case KeyEvent.KEYCODE_DPAD_LEFT: code = 37; break;
			case KeyEvent.KEYCODE_DPAD_UP: code = 38; break;
			case KeyEvent.KEYCODE_DPAD_RIGHT: code = 39; break;
			case KeyEvent.KEYCODE_DPAD_DOWN: code = 40; break;
			case KeyEvent.KEYCODE_DPAD_CENTER: case KeyEvent.KEYCODE_ENTER: case KeyEvent.KEYCODE_NUMPAD_ENTER: code = 13; break;
			case KeyEvent.KEYCODE_BACK: code = 27; break;
			default: return super.dispatchKeyEvent(event);
		}
		boolean isDown = event.getAction() == KeyEvent.ACTION_DOWN;
		web.evaluateJavascript("window.tvKey&&tvKey(" + code + "," + isDown + "," + (event.getRepeatCount() > 0) + ")", null);
		return true;
	}

	@Override
	protected void onResume() {
		super.onResume();
		web.onResume();
		web.requestFocus();
		lookAgain();
	}

	@Override
	protected void onPause() {
		web.onPause();
		super.onPause();
	}

	@Override
	protected void onDestroy() {
		TvInputManager manager = (TvInputManager) getSystemService(TV_INPUT_SERVICE);
		if (manager != null) manager.unregisterCallback(plugs);
		web.destroy();
		super.onDestroy();
	}
}

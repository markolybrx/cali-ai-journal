import fs from 'node:fs';
import path from 'node:path';

const manifestPath = path.join('android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) { process.exit(1); }
let xml = fs.readFileSync(manifestPath, 'utf8');
const permissions = [
  "android.permission.INTERNET",
  "android.permission.ACCESS_NETWORK_STATE",
  "android.permission.ACCESS_WIFI_STATE",
  "android.permission.RECORD_AUDIO",
  "android.permission.MODIFY_AUDIO_SETTINGS",
  "android.permission.CAMERA",
  "android.permission.POST_NOTIFICATIONS",
  "android.permission.RECEIVE_BOOT_COMPLETED",
  "android.permission.WAKE_LOCK",
  "android.permission.VIBRATE"
];
const missing = permissions.filter((p) => !xml.includes(p)).map((p) => `    <uses-permission android:name="${p}" />`).join("\n");
if (missing) xml = xml.replace("</manifest>", `${missing}\n</manifest>`);
if (!xml.includes("android:usesCleartextTraffic")) xml = xml.replace("<application", '<application\n        android:usesCleartextTraffic="true"');
if (!xml.includes("android.intent.action.SEND")) {
  const shareFilter = "            <intent-filter>\n                <action android:name=\"android.intent.action.SEND\" />\n                <category android:name=\"android.intent.category.DEFAULT\" />\n                <data android:mimeType=\"text/*\" />\n                <data android:mimeType=\"image/*\" />\n            </intent-filter>";
  xml = xml.replace("</activity>", `${shareFilter}\n        </activity>`);
}
fs.writeFileSync(manifestPath, xml, 'utf8');
console.log("==> Patched AndroidManifest.xml cleanly.");

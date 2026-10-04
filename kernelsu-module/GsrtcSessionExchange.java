import java.io.*;
import java.net.*;
import java.security.*;
import java.util.Base64;
import javax.crypto.*;
import javax.crypto.spec.*;

public class GsrtcSessionExchange {
    private static final String PREFS_PATH = "/data/data/com.infiniumsolutionzgsrtc.myapplication/shared_prefs/GSRTC.xml";
    private static final String SESSION_URL = "https://gujaratrajyamargvahanvyavaharcorporationtrackingapi.infinium.management/api/integrity/session";

    private static Cipher getCipher(int mode) throws Exception {
        byte[] ivBytes = new byte[16];
        System.arraycopy("fldsjfodasjifudslfjdsaofshaufihadsf".getBytes("UTF-8"), 0, ivBytes, 0, 16);
        IvParameterSpec ivSpec = new IvParameterSpec(ivBytes);

        MessageDigest md = MessageDigest.getInstance("SHA-256");
        byte[] keyBytes = md.digest("GSRTCKey".getBytes("UTF-8"));
        SecretKeySpec keySpec = new SecretKeySpec(keyBytes, "AES");

        Cipher cipher = Cipher.getInstance("AES/CBC/PKCS5Padding");
        cipher.init(mode, keySpec, ivSpec);
        return cipher;
    }

    public static String decrypt(String encB64) throws Exception {
        byte[] data = Base64.getDecoder().decode(encB64.trim());
        byte[] dec = getCipher(Cipher.DECRYPT_MODE).doFinal(data);
        return new String(dec, "UTF-8");
    }

    public static String encrypt(String plain) throws Exception {
        byte[] enc = getCipher(Cipher.ENCRYPT_MODE).doFinal(plain.getBytes("UTF-8"));
        return Base64.getEncoder().encodeToString(enc);
    }

    public static void main(String[] args) {
        try {
            String androidId = args.length > 0 ? args[0] : "b5f73259295a8484";
            String prefsPath = args.length > 1 ? args[1] : PREFS_PATH;

            // 1. Read GSRTC.xml
            File prefsFile = new File(prefsPath);
            if (!prefsFile.exists()) {
                System.err.println("Prefs file not found: " + prefsPath);
                System.exit(1);
            }

            BufferedReader reader = new BufferedReader(new FileReader(prefsFile));
            String line;
            String encPlayToken = null;
            StringBuilder xmlContent = new StringBuilder();
            while ((line = reader.readLine()) != null) {
                xmlContent.append(line).append("\n");
                if (line.contains("K79vOpygqEhdYCjTtcK68UxlXozBFODyoGqGuO7DjOM=")) {
                    int start = line.indexOf('>') + 1;
                    int end = line.lastIndexOf('<');
                    if (start > 0 && end > start) {
                        encPlayToken = line.substring(start, end).trim();
                    }
                }
            }
            reader.close();

            if (encPlayToken == null || encPlayToken.isEmpty()) {
                System.err.println("PLAYINTEGRITYTOKEN not found in prefs");
                System.exit(2);
            }

            // 2. Decrypt Play Integrity token
            String playToken = decrypt(encPlayToken);
            System.err.println("Decrypted Play Integrity token (length: " + playToken.length() + ")");

            // 3. Exchange for session token
            URL url = new URL(SESSION_URL);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("X-Integrity-Token", playToken);
            conn.setRequestProperty("X-Android-Id", androidId);
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8");
            conn.setRequestProperty("User-Agent", "Dalvik/2.1.0 (Linux; U; Android 14; Pixel 7 Build/AP2A.240905.003)");
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(15000);

            // Send empty body
            conn.getOutputStream().close();

            int status = conn.getResponseCode();
            InputStream is = (status >= 200 && status < 300) ? conn.getInputStream() : conn.getErrorStream();
            BufferedReader in = new BufferedReader(new InputStreamReader(is));
            StringBuilder resp = new StringBuilder();
            while ((line = in.readLine()) != null) {
                resp.append(line);
            }
            in.close();

            if (status != 200) {
                System.err.println("Exchange failed: HTTP " + status + ": " + resp);
                System.exit(3);
            }

            String respStr = resp.toString();
            // Parse token: {"token":"..."}
            String search = "\"token\":\"";
            int idx = respStr.indexOf(search);
            if (idx == -1) {
                System.err.println("No token in response: " + respStr);
                System.exit(4);
            }
            int endIdx = respStr.indexOf("\"", idx + search.length());
            String jwtToken = respStr.substring(idx + search.length(), endIdx);

            System.err.println("Successfully minted JWT (length: " + jwtToken.length() + ")");

            // 4. Encrypt JWT and write back to GSRTC.xml
            String encJwt = encrypt(jwtToken);
            
            // Reconstruct XML with GINTEGRETYTOKEN
            String xml = xmlContent.toString();
            String tokenKeyTag = "name=\"C+DTwooa4b+0iU3wv4CV3g==\"";
            String newEntry = "    <string name=\"C+DTwooa4b+0iU3wv4CV3g==\">" + encJwt + "</string>\n";
            
            if (xml.contains(tokenKeyTag)) {
                xml = xml.replaceAll("(?m)^.*name=\"C\\+DTwooa4b\\+0iU3wv4CV3g==\".*$\n?", newEntry);
            } else {
                int insertPos = xml.lastIndexOf("</map>");
                if (insertPos != -1) {
                    xml = xml.substring(0, insertPos) + newEntry + "</map>\n";
                }
            }

            FileWriter writer = new FileWriter(prefsFile);
            writer.write(xml);
            writer.close();

            // Print the raw JWT to stdout for calling scripts
            System.out.println(jwtToken);
            System.exit(0);

        } catch (Exception e) {
            System.err.println("Error: " + e.getMessage());
            e.printStackTrace();
            System.exit(5);
        }
    }
}

# ST Tracker — Standalone Landing Page

Modern, high-converting, responsive, and bilingual (English + ગુજરાતી) landing page for **ST Tracker**.

Designed to be hosted independently on a custom subdomain (e.g., `st.shivrajsinh.in`, `info.shivrajsinh.in`, or `gsrtc.shivrajsinh.in`), linking directly into the live app at [`tracker.shivrajsinh.in`](https://tracker.shivrajsinh.in).

---

## 🌟 Key Features

- ⚡ **Zero-dependency, pure static assets**: Vanilla HTML5, CSS3, and modern JavaScript.
- 🌐 **Full Bilingual support**: Instant toggle between **English** and **ગુજરાતી** without page reload.
- 🌓 **Adaptive Themes**: Auto dark/light mode detection with persistent manual toggle.
- 📱 **Interactive Live Bus Simulator**: Interactive mobile phone frame showcasing real-time GPS movement, speed metrics, ETA calculations, and stop timeline.
- 🔍 **Direct Jump Search Box**: Commuters can enter a number plate (e.g. `GJ-18-ZT-1028`) or select popular routes (e.g. Ahmedabad ⇄ Rajkot) to immediately launch tracking on the live app.
- 📊 **Comparison Matrix**: Highlights advantages of ST Tracker vs official apps and static boards.
- 📥 **Step-by-Step PWA Install Guide**: Interactive tabbed guide for Android (Chrome), iPhone (Safari Add to Home Screen), and Desktop.
- ❓ **Interactive FAQ Accordion**: Expandable answers to common commuter questions.
- 🛡️ **SEO & Social Previews**: Complete Open Graph, Twitter Cards, and structured meta tags.

---

## 🚀 Deployment Options

### Option 1: Deploy on Existing Server with Nginx (Oracle Cloud VM)

If deploying to your existing VM (`130.210.21.111`):

1. **DNS Setup**:
   Add a DNS record in Cloudflare or your DNS registrar:
   - Type: `A`
   - Name: `st` (for `st.shivrajsinh.in`)
   - Content: `130.210.21.111`
   - Proxy status: Proxied (Orange cloud)

2. **Nginx Configuration**:
   Create a new site configuration `/etc/nginx/sites-available/st-landing`:
   ```nginx
   server {
       listen 80;
       server_name st.shivrajsinh.in;

       root /home/ubuntu/ST-Tracker/landing;
       index index.html;

       location / {
           try_files $uri $uri/ =404;
           add_header X-Content-Type-Options nosniff;
           add_header X-Frame-Options DENY;
           add_header Referrer-Policy strict-origin-when-cross-origin;
       }

       location /icons/ {
           expires 1y;
           add_header Cache-Control "public, immutable";
       }

       location ~* \.(css|js)$ {
           expires 1d;
           add_header Cache-Control "public, stale-while-revalidate=604800";
       }
   }
   ```

3. **Enable and Issue SSL**:
   ```bash
   sudo ln -s /etc/nginx/sites-available/st-landing /etc/nginx/sites-enabled/
   sudo nginx -t
   sudo systemctl reload nginx
   sudo certbot --nginx -d st.shivrajsinh.in
   ```

---

### Option 2: Cloudflare Pages (Recommended — 100% Free & Global CDN)

1. Go to **Cloudflare Dashboard** → **Workers & Pages** → **Create Application** → **Pages**.
2. Connect your GitHub repository (`gsrtc-live-tracker`).
3. Set:
   - **Build output directory**: `landing`
   - **Root directory**: `/`
   - **Build command**: *(leave blank)*
4. Click **Deploy**.
5. In **Custom Domains**, add `st.shivrajsinh.in` or your chosen subdomain. Cloudflare handles SSL automatically with zero server load!

---

### Option 3: Vercel / Netlify

- **Vercel**:
  1. Import the repository in Vercel.
  2. Set **Root Directory** to `landing`.
  3. Deploy.
  4. Under **Settings → Domains**, add `st.shivrajsinh.in`.

---

## 💻 Local Preview & Testing

To preview the landing page locally:

```bash
# Using Node's npx
npx serve landing -l 3000

# Or using Python
cd landing && python3 -m http.server 3000
```
Then visit: `http://localhost:3000`

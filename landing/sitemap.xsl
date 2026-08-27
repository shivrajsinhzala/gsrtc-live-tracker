<?xml version="1.0" encoding="UTF-8"?>
<!--
  Purely cosmetic: Google's crawler ignores this and reads the raw <url> entries underneath,
  exactly as before. It exists because a browser opening sitemap.xml directly renders the file
  as flowing, tag-stripped text with no visual structure at all — one long unbroken paragraph of
  URLs and dates — regardless of the XML's own Content-Type. An XSLT stylesheet reference is the
  standard fix every major sitemap generator ships for this, applied client-side only.
-->
<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:sitemap="http://www.sitemaps.org/schemas/sitemap/0.9">
<xsl:output method="html" encoding="UTF-8" indent="yes"/>
<xsl:template match="/">
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>Sitemap — ST Tracker</title>
<meta name="robots" content="noindex"/>
<style>
  :root{
    --ink:#14213d; --ink-2:#5b6786; --ink-3:#8791ab;
    --surface:#f5f6fb; --surface-2:#ffffff; --line:#dde2ee; --brand:#1b3c77; --brand-soft:#e3ebfb;
  }
  @media (prefers-color-scheme: dark){
    :root{
      --ink:#eef1fa; --ink-2:#b7c0d8; --ink-3:#7c88a6;
      --surface:#0f1830; --surface-2:#16203f; --line:#28345c; --brand:#7fa3e8; --brand-soft:#1c2c50;
    }
  }
  *{ box-sizing:border-box; }
  body{
    margin:0; background:var(--surface); color:var(--ink);
    font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
  }
  .wrap{ max-width:920px; margin:0 auto; padding:32px 20px 64px; }
  h1{ font-size:20px; margin:0 0 6px; }
  p.lede{ color:var(--ink-2); margin:0 0 24px; font-size:14px; }
  table{ width:100%; border-collapse:collapse; background:var(--surface-2); border:1px solid var(--line); border-radius:10px; overflow:hidden; }
  th{
    text-align:left; font-size:11px; text-transform:uppercase; letter-spacing:.05em;
    color:var(--ink-3); padding:10px 14px; border-bottom:1px solid var(--line); background:var(--surface);
  }
  td{ padding:10px 14px; border-bottom:1px solid var(--line); font-size:13.5px; vertical-align:top; }
  tr:last-child td{ border-bottom:0; }
  a{ color:var(--brand); text-decoration:none; word-break:break-all; }
  a:hover{ text-decoration:underline; }
  td.num{ color:var(--ink-3); white-space:nowrap; font-variant-numeric:tabular-nums; }
  .count{ color:var(--ink-3); }
</style>
</head>
<body>
<div class="wrap">
  <h1>ST Tracker — sitemap</h1>
  <p class="lede">
    <xsl:value-of select="count(sitemap:urlset/sitemap:url)"/> URL(s). This page is a
    human-readable view of <a href="sitemap.xml">sitemap.xml</a> — search engines read the
    underlying XML directly and never see this styling.
  </p>
  <table>
    <tr><th>URL</th><th>Last modified</th><th>Priority</th></tr>
    <xsl:for-each select="sitemap:urlset/sitemap:url">
      <tr>
        <td><a href="{sitemap:loc}"><xsl:value-of select="sitemap:loc"/></a></td>
        <td class="num"><xsl:value-of select="sitemap:lastmod"/></td>
        <td class="num"><xsl:value-of select="sitemap:priority"/></td>
      </tr>
    </xsl:for-each>
  </table>
</div>
</body>
</html>
</xsl:template>
</xsl:stylesheet>

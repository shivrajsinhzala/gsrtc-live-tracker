#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES } from '../landing/pages.data.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'landing');
const SITE = 'https://gsrtc.shivrajsinh.in';
const NOW = new Date().toUTCString();

const items = [
  {
    title: 'GSRTC Live Bus Tracking — Track Any Gujarat ST Bus on a Map | ST Tracker',
    link: `${SITE}/`,
    description: 'Track any Gujarat ST (GSRTC) bus live on a map by its number plate. See where it is now, when it reaches your stop, full timetables between any two stations, and alerts before it arrives.',
    guid: `${SITE}/`,
    pubDate: NOW,
  },
  ...PAGES.map((p) => ({
    title: p.title,
    link: `${SITE}/${p.slug}.html`,
    description: p.description,
    guid: `${SITE}/${p.slug}.html`,
    pubDate: NOW,
  })),
];

const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>ST Tracker — Gujarat ST (GSRTC) Bus Tracking &amp; Timetables</title>
    <link>${SITE}/</link>
    <description>Live GPS bus tracking and timetables for Gujarat ST (GSRTC) buses across 19,000+ stations.</description>
    <language>en-IN</language>
    <lastBuildDate>${NOW}</lastBuildDate>
    <atom:link href="${SITE}/rss.xml" rel="self" type="application/rss+xml"/>
${items.map((it) => `    <item>
      <title><![CDATA[${it.title}]]></title>
      <link>${it.link}</link>
      <guid isPermaLink="true">${it.guid}</guid>
      <pubDate>${it.pubDate}</pubDate>
      <description><![CDATA[${it.description}]]></description>
    </item>`).join('\n')}
  </channel>
</rss>
`;

fs.writeFileSync(path.join(OUT, 'rss.xml'), rssXml);
fs.writeFileSync(path.join(OUT, 'feed.xml'), rssXml);
console.log(`Generated rss.xml and feed.xml with ${items.length} items.`);

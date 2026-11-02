/**
 * SOAP client module for the GSRTC reservation API.
 */

import * as db from './db.mjs';
import * as uptime from './uptime.mjs';

export const config = {
  endpoint: 'https://gsrtc.in/GSRTCWSAnd/reservationservice',
  timeoutMs: 12000,
  retries: 1,
};

export class SoapError extends Error {
  constructor(message, status = 502, detail = '') {
    super(message);
    this.name = 'SoapError';
    this.status = status;
    this.detail = detail;
  }
}

/**
 * Parses simple XML into a JSON object.
 * Handles both single items and arrays (when tags repeat).
 */
function parseXml(xml) {
  if (typeof xml !== 'string') return {};
  
  const result = {};
  const tagRegex = /<([a-zA-Z0-9_:-]+)[^>]*>([\s\S]*?)<\/\1>/g;
  let match;
  let hasMatches = false;
  
  while ((match = tagRegex.exec(xml)) !== null) {
    hasMatches = true;
    let [_, tag, content] = match;
    
    // Strip namespace prefix
    if (tag.includes(':')) tag = tag.split(':')[1];
    
    const hasNested = /<[a-zA-Z0-9_:-]+[^>]*>[\s\S]*?<\/[a-zA-Z0-9_:-]+>/.test(content);
    let parsedContent;
    if (hasNested) {
      parsedContent = parseXml(content);
    } else {
      parsedContent = content.trim()
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");
    }
    
    if (result[tag] !== undefined) {
      if (!Array.isArray(result[tag])) {
        result[tag] = [result[tag]];
      }
      result[tag].push(parsedContent);
    } else {
      result[tag] = parsedContent;
    }
  }
  
  if (!hasMatches) return xml.trim();
  return result;
}

/** Capitalizes every object key's first letter (shallow — these responses are flat). */
function normalizeKeys(value) {
  if (Array.isArray(value)) return value.map(normalizeKeys);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k.charAt(0).toUpperCase() + k.slice(1)] = normalizeKeys(v);
    }
    return out;
  }
  return value;
}

/**
 * Strips the SOAP envelope and parses the XML response into JSON.
 */
function unwrap(xml, method) {
  const fault = xml.match(/<[a-z0-9_:-]*Fault[^>]*>([\s\S]*?)<\/[a-z0-9_:-]*Fault>/i);
  if (fault) {
    const fs = fault[1].match(/<faultstring[^>]*>([\s\S]*?)<\/faultstring>/i);
    const detail = fs ? fs[1].trim() : fault[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

    // "No Data" is the operator saying the query was fine and there is simply nothing to return,
    // exactly like the plain-text NO DATA FOUND bodies the ASMX host sends (see upstream.mjs).
    // It arrives dressed as a SOAP fault because this service reports an empty stored-procedure
    // result as a Java exception — a trip with no published pickup points answers
    // "ResultSet is from UPDATE. No Data." That is an empty list, not a failure, and turning it
    // into one told riders the service was broken when it was working correctly.
    if (/\bno data\b|\bno record/i.test(detail)) return [];

    const status = /invalid|not found|please try/i.test(detail) ? 400 : 502;
    throw new SoapError(detail, status, detail);
  }

  // Self-closing empty response (e.g. <ns2:GetServiceDetailsByTripCodeResponse .../>)
  const emptyResRegex = new RegExp(`<[a-zA-Z0-9_:-]*${method}Response[^>]*\\/>`, 'i');
  if (emptyResRegex.test(xml)) {
    return [];
  }

  let content = xml;
  const resRegex = new RegExp(`<([a-zA-Z0-9_:-]*${method}Response)[^>]*>([\\s\\S]*?)<\\/\\1>`, 'i');
  const resMatch = xml.match(resRegex);

  if (resMatch) {
    content = resMatch[2];
    if (!content.trim()) return [];
  }

  let parsed = parseXml(content);

  // Unlike the ASMX host used elsewhere, this reservation SOAP service doesn't wrap its result
  // in <return> — it echoes the method name as a single wrapper tag around the actual fields
  // (e.g. <GetPnrDetailsResponse><GetPnrDetails>...fields...</GetPnrDetails></...>). Strip that
  // layer too, or every field ends up nested one level too deep.
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const keys = Object.keys(parsed);
    if (keys.length === 1 && keys[0].toLowerCase() === method.toLowerCase()) {
      parsed = parsed[keys[0]];
    }
  }

  if (parsed && typeof parsed === 'object' && 'return' in parsed) {
    const ret = parsed['return'];
    return normalizeKeys(Array.isArray(ret) ? ret : [ret]);
  }

  return normalizeKeys(Array.isArray(parsed) ? parsed : [parsed]);
}

/**
 * Sends one request (POST envelope or GET query string) with retry on transient
 * network/5xx failures, and unwraps the SOAP response into JSON.
 */
async function send(method, fetchUrl, fetchOpts) {
  let lastError;
  for (let i = 0; i <= config.retries; i += 1) {
    try {
      const res = await fetch(fetchUrl, {
        ...fetchOpts,
        signal: AbortSignal.timeout(config.timeoutMs),
      });

      db.gsrtcCalls.record('SOAP/' + method, res.status);

      const text = await res.text();

      if (!res.ok) {
        // The body is parsed before the status code is believed. This service returns HTTP 500
        // for an empty stored-procedure result as well as for a real fault, so the envelope is
        // the only thing that distinguishes "nothing to return" from "something broke" — and
        // unwrap() answers `[]` for the first. Its return value was previously discarded here,
        // so an empty result still surfaced as "operator returned HTTP 500".
        let parsed;
        try {
          parsed = unwrap(text, method);
        } catch (e) {
          if (e instanceof SoapError) throw e;
        }
        if (parsed !== undefined) return parsed;
        const snippet = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
        throw new SoapError(`${method}: operator returned HTTP ${res.status}`, res.status, snippet);
      }

      return unwrap(text, method);
    } catch (e) {
      if (e instanceof SoapError) {
        lastError = e;
      } else {
        lastError = new SoapError(
          e.name === 'TimeoutError' || e.name === 'AbortError'
            ? `${method}: operator timed out` : `${method}: ${e.message}`,
          504
        );
      }
      if (i < config.retries) await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw lastError;
}

/**
 * POSTs a SOAP envelope to the reservation endpoint.
 */
function call(method, bodyXml) {
  const envelope = `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ser="com.gsrtc.prws.service.bo">
  <soap:Body>
    <ser:${method}>
${bodyXml}
    </ser:${method}>
  </soap:Body>
</soap:Envelope>`;

  return send(method, config.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      'Authorization': 'Basic cmFkd3NuaWM6cmFkd3NuaWM=',
      'Accept': '*/*',
    },
    body: envelope,
  });
}

/**
 * GETs a query-param endpoint on the same reservation host (some methods, like
 * GetVehicleNobyPnrNo, are exposed this way instead of as a SOAP-body call).
 */
function callGet(method, params) {
  const qs = new URLSearchParams(params).toString();
  return send(method, `${config.endpoint}/${method}?${qs}`, {
    method: 'GET',
    headers: {
      'Authorization': 'Basic cmFkd3NuaWM6cmFkd3NuaWM=',
      'Accept': '*/*',
    },
  });
}

/**
 * Fetches PNR details from the SOAP service.
 * @param {string} pnrNo The PNR number to look up
 * @returns {Promise<Array>} Parsed array of PNR details
 */
export function pnrDetails(pnrNo) {
  const body = `      <arg0>
        <counterCode>MBSTC</counterCode>
        <pnrNo>${pnrNo}</pnrNo>
        <vehicleNo>0</vehicleNo>
        <userName>GSANDROID</userName>
      </arg0>`;
  return call('GetPnrDetails', body);
}

/**
 * Fetches just the vehicle number assigned to a PNR. `GetPnrDetails` above is keyed to a
 * `counterCode` ("MBSTC") that only matches tickets booked at that counter, so it comes back
 * `vehicleNo: "0"` for most real bookings (online or another counter) even while the bus is
 * actively running. This endpoint has no counter dependency and resolves the plate directly.
 * @param {string} pnrNo The PNR number to look up
 * @returns {Promise<Array<string>>} Array containing the vehicle number
 */
export function vehicleByPnr(pnrNo) {
  return callGet('GetVehicleNobyPnrNo', { arg0: pnrNo });
}

/**
 * Fetches ticket tracking history details from the SOAP service.
 * @param {string} pnrNo The PNR number
 * @param {string} mobileNo The associated mobile number
 * @returns {Promise<Array>} Parsed array of ticket details
 */
export function ticketHistory(pnrNo, mobileNo) {
  const body = `      <arg0>
        <counterCode>MBSTC</counterCode>
        <mobileNo>${mobileNo}</mobileNo>
        <pnrNo>${pnrNo}</pnrNo>
        <userName>GSANDROID</userName>
      </arg0>`;
  return call('GetTicketTrackHistoryDetails', body);
}

/**
 * Fetches vehicle number assigned to a trip code from the SOAP service.
 * @param {string} tripCode The trip code to look up
 * @returns {Promise<Array>} Parsed array of vehicle / trip details
 */
export function tripVehicles(tripCode) {
  const body = `      <arg0>
        <counterCode>MBSTC</counterCode>
        <tripCode>${tripCode}</tripCode>
        <userName>GSANDROID</userName>
      </arg0>`;
  return call('GetVechileNosByTripCode', body);
}

/**
 * Fetches pickup point sequence with boarding times for a PNR / trip.
 * @param {object} params { pnrNo, status, tripCode, vehicleNo }
 * @returns {Promise<Array>} Parsed array of pickup point stops
 */
export function pnrPickupPoints({ pnrNo = '0', status = '0', tripCode = '0', vehicleNo = '0' } = {}) {
  const body = `      <arg0>
        <pnrNo>${pnrNo || '0'}</pnrNo>
        <status>${status || '0'}</status>
        <tripCode>${tripCode || '0'}</tripCode>
        <vehicleNo>${vehicleNo || '0'}</vehicleNo>
      </arg0>`;
  return call('GetPickupPointDetailsByPnrNo', body);
}

/**
 * Fetches the reservation system's full stand gazetteer: every bookable place with its own
 * `placeID`, a *different* id space from the TransistService station ids used everywhere else
 * in this app. There is no way to ask this service for one place by name — it only ever answers
 * with the whole list (~5,500 rows) — so callers cache this rather than calling it per lookup.
 * No `arg0` — the app's own client sends none for this method either.
 * @returns {Promise<Array<{PlaceCode, PlaceId, PlaceName, StateCode, StateName}>>}
 */
export function addressPlaceList() {
  return call('GetAddressPlaceList', '');
}

/**
 * Searches "book now" services between two reservation-system place ids, for whatever is
 * currently close enough to departure to be bookable today. This is the only method on this
 * service that returns a vehicle number *and* a conductor's mobile number together — advance
 * bookings (`GetAvailableServiceDetails`) return neither, because no vehicle or conductor is
 * assigned to a service until it is close to running.
 *
 * Same counter identity (`MBSTC` / `GSANDROID`) this module's other exports already use — there
 * is no separate credential here, just a different read-only method on the same service.
 * @param {object} params { startPlaceID, endPlaceID, adultCount }
 * @returns {Promise<Array>} Parsed array of current services, each optionally carrying
 *   VehicleNo and ConductorMobileNo when the operator has assigned them yet.
 */
export function currentServiceDetails({ startPlaceID, endPlaceID, adultCount = 1 } = {}) {
  const body = `      <arg0>
        <adultTicketFare>0</adultTicketFare>
        <childTicketFare>0</childTicketFare>
        <counterCode>MBSTC</counterCode>
        <createdBy>2800</createdBy>
        <userName>GSANDROID</userName>
        <startPlaceID>${startPlaceID}</startPlaceID>
        <endPlaceID>${endPlaceID}</endPlaceID>
        <totFemales>0</totFemales>
        <totMales>${adultCount}</totMales>
      </arg0>`;
  return call('GetCurrentServiceDetails', body);
}

/**
 * Fetches all currently active live trip codes across Gujarat.
 * @returns {Promise<Array<{tripCode: string}>>}
 */
export function liveTripCodesList() {
  return call('GetLiveTripCodesList', '');
}

/**
 * Fetches live details for a specific active trip code, including vehicle number,
 * conductor mobile number, depot, division, start place, and destination place.
 * @param {string} tripCode
 * @returns {Promise<Array<{vehicleNo, conductorNo, startPlaceName, endPlaceName, depotName, divisonName, className, actualdate, tripCode}>>}
 */
export function liveTripCodeDetails(tripCode) {
  const body = `      <arg0>${tripCode}</arg0>`;
  return call('GetLiveTripCodeDetailsList', body);
}

/**
 * Fetches all running vehicles and conductor mobile numbers on a route corridor
 * by reservation place IDs.
 * @param {object} params { fromPlaceID, toPlaceID }
 * @returns {Promise<Array<{vehicleNo, conMobileNo, tripCode, depTime, arrTime, orgin, destination, fromPlace, toPlace}>>}
 */
export function vehicleNosByPlaceId({ fromPlaceID, toPlaceID }) {
  const body = `      <arg0>
        <counterCode>MBSTC</counterCode>
        <fromPlaceID>${fromPlaceID}</fromPlaceID>
        <toPlaceID>${toPlaceID}</toPlaceID>
        <userName>GSANDROID</userName>
      </arg0>`;
  return call('GetVechileNosByPlaceID', body);
}

/**
 * Fetches city boarding and pickup points for a bookable service id.
 * @param {string|number} pickServiceId
 * @returns {Promise<Array<{pickupPointName, pickupPointTime, adultTicketFare, childTicketFare}>>}
 */
export function currentServicePickupPoints(pickServiceId) {
  const body = `      <arg0>
        <counterCode>MBSTC</counterCode>
        <createdBy>2800</createdBy>
        <userName>GSANDROID</userName>
        <pickServiceId>${pickServiceId}</pickServiceId>
        <serviceClass>0</serviceClass>
        <totFemales>0</totFemales>
        <totMales>0</totMales>
      </arg0>`;
  return call('GetCurrentServicePickupPoints', body);
}

/**
 * Dynamically queries active tracking credentials from the official GSRTC reservation SOAP service.
 * Returns { username, password } (e.g. { username: 'Amnex', password: 'AmnEX@0402!!#' }).
 */
export async function trackmyBusCredentials() {
  const res = await call('GetTrackmyBusCredentials', '');
  const item = Array.isArray(res) ? res[0] : res;
  const raw = typeof item === 'string' ? item : (item?.GetTrackmyBusCredentials || item?.getTrackmyBusCredentials || '');
  const [username, password] = String(raw).split(',').map((s) => s.trim());
  if (username && password) {
    return { username, password };
  }
  return null;
}

/**
 * Fetches stop-by-stop schedule and pickup points for a specific trip code.
 * @param {string} tripCode
 * @returns {Promise<Array<{placeName, pickPointName, pickupPointTime, className, depotName, serviceID}>>}
 */
export async function serviceDetailsByTripCode(tripCode) {
  const body = `      <arg0>${tripCode}</arg0>`;
  const startedAt = Date.now();
  try {
    const rawStops = await call('GetServiceDetailsByTripCode', body);
    const stops = (Array.isArray(rawStops) ? rawStops : (rawStops ? [rawStops] : []))
      .filter((s) => s && typeof s === 'object' && (s.PlaceName || s.PickPointName || s.PlaceID));
    // An empty list is the operator saying it has no schedule for that code — an answer, not an
    // outage — so it still counts as the service being up.
    uptime.record('GetServiceDetailsByTripCode', true, Date.now() - startedAt);
    return stops;
  } catch (e) {
    uptime.record('GetServiceDetailsByTripCode', false, Date.now() - startedAt, e.message);
    throw e;
  }
}




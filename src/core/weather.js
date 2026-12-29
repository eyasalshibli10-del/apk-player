'use strict';
const { UserError } = require('./errors');

/** Weather by city name from Open-Meteo, which needs no account. Only the city is sent. */
const get = async (fetch, url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

async function findCity(fetch, name) {
  let found;
  try {
    found = await get(fetch, `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: 1, language: 'ar', format: 'json' })}`);
  } catch {
    throw new UserError('WEATHER', 'تعذّر الاتصال بخدمة الطقس، فلم تُحفظ المدينة الجديدة. بقية الإعدادات محفوظة.');
  }
  const place = found.results?.[0];
  if (!place) throw new UserError('CITY', `لم توجد مدينة باسم «${name}»، فلم تُحفظ. بقية الإعدادات محفوظة.`);
  // The Latin name is only a nicety for the oldest Android, so failing to get it is fine.
  const latin = await get(fetch, `https://geocoding-api.open-meteo.com/v1/get?${new URLSearchParams({ id: place.id, language: 'en', format: 'json' })}`).then((p) => p.name, () => '');
  return { name: String(place.name), latin: String(latin || ''), latitude: Number(place.latitude), longitude: Number(place.longitude) };
}

async function fetchWeather(fetch, city) {
  const data = await get(fetch, `https://api.open-meteo.com/v1/forecast?${new URLSearchParams({
    latitude: city.latitude, longitude: city.longitude, current: 'temperature_2m,weather_code,is_day', daily: 'temperature_2m_max,temperature_2m_min', timezone: 'auto', forecast_days: 1,
  })}`);
  const weather = {
    now: Math.round(data.current.temperature_2m),
    high: Math.round(data.daily.temperature_2m_max[0]),
    low: Math.round(data.daily.temperature_2m_min[0]),
    code: data.current.weather_code,
    day: data.current.is_day === 1,
  };
  if (![weather.now, weather.high, weather.low, weather.code].every(Number.isFinite)) throw new Error('Unexpected weather reply');
  return weather;
}

/** A saved city, or null if the settings file holds anything else. */
function cleanCity(city) {
  const ok = city && typeof city.name === 'string' && city.name && Number.isFinite(city.latitude) && Number.isFinite(city.longitude);
  return ok ? { name: city.name, latin: String(city.latin || ''), latitude: city.latitude, longitude: city.longitude } : null;
}

module.exports = { findCity, fetchWeather, cleanCity };

const WEATHER_REPORT_KEY_PREFIX = 'a9-pmo-screensaver:weather-report:';

export function weatherReportStorageKey(scopeType, scopeKey) {
  return `${WEATHER_REPORT_KEY_PREFIX}${scopeType}:${scopeKey}`;
}

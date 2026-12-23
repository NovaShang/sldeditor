/**
 * The user's country, for defaults that follow it (paper, symbols). The clock
 * decides, by the zones of the countries whose defaults differ: a browser in
 * US English says nothing about where it is, and neither does one in Spanish in
 * New York. The language is asked only when the clock keeps its place to itself
 * (UTC). Anywhere else the answer is undefined and the default is ISO / IEC.
 */
const ZONES: Readonly<Record<string, string>> = {
  US: `America/ New_York Detroit Kentucky/Louisville Kentucky/Monticello Louisville
    Indiana/Indianapolis Indiana/Vincennes Indiana/Winamac Indiana/Marengo Indiana/Petersburg Indiana/Vevay
    Indiana/Tell_City Indiana/Knox Indianapolis Fort_Wayne Knox_IN
    Chicago Menominee North_Dakota/Center North_Dakota/New_Salem North_Dakota/Beulah
    Denver Shiprock Boise Phoenix Los_Angeles Anchorage Juneau Sitka Metlakatla Yakutat Nome Adak Atka`,
  CA: `America/ St_Johns Halifax Glace_Bay Moncton Goose_Bay Blanc-Sablon Montreal Toronto Nipigon Thunder_Bay
    Iqaluit Pangnirtung Atikokan Coral_Harbour Winnipeg Rainy_River Resolute Rankin_Inlet Regina Swift_Current
    Edmonton Cambridge_Bay Yellowknife Inuvik Creston Dawson_Creek Fort_Nelson Whitehorse Dawson Vancouver`,
  PR: 'America/ Puerto_Rico',
  MX: `America/ Mexico_City Cancun Merida Monterrey Matamoros Chihuahua Ciudad_Juarez Ojinaga Mazatlan
    Bahia_Banderas Hermosillo Tijuana Ensenada Santa_Isabel`,
  BZ: 'America/ Belize',
  CL: 'America/ Santiago Punta_Arenas Coyhaique',
  CO: 'America/ Bogota',
  CR: 'America/ Costa_Rica',
  GT: 'America/ Guatemala',
  NI: 'America/ Managua',
  PA: 'America/ Panama',
  PH: 'Asia/ Manila',
  SV: 'America/ El_Salvador',
  VE: 'America/ Caracas',
};

const BY_ZONE = new Map<string, string>([
  ...Object.entries(ZONES).flatMap(([region, list]) => {
    const [area, ...places] = list.split(/\s+/);
    return places.map((p): [string, string] => [area + p, region]);
  }),
  ...['Pacific/Honolulu', 'Pacific/Johnston', 'Navajo', 'EST5EDT', 'CST6CDT', 'MST7MDT', 'PST8PDT'].map((z): [string, string] => [z, 'US']),
]);
/** Names from before 1993, whole countries at once. */
const OLD = { US: 'US', Canada: 'CA', Mexico: 'MX', Chile: 'CL' } as const;
/** Clocks that do not say where they are. */
const NOWHERE = /^($|UTC|UCT|GMT|Etc\/|Universal|Zulu)/;

export function regionOf(
  languages: readonly string[] = typeof navigator === 'undefined' ? [] : (navigator.languages ?? []),
  timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '',
): string | undefined {
  if (NOWHERE.test(timeZone)) return languages.map((l) => /-([A-Z]{2})\b/.exec(l)?.[1]).find(Boolean);
  return BY_ZONE.get(timeZone) ?? OLD[/^(\w+)\//.exec(timeZone)?.[1] as keyof typeof OLD];
}

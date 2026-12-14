// Shared config for the Bath facts pipeline. Run on a laptop, never in the app.
// Sources (open data only; see CREDITS in index.html):
//  - Historic England NHLE (OGL v3.0) via historicengland.org.uk list API / downloads
//  - OpenStreetMap (ODbL) via Overpass
//  - Wikidata (CC0) via SPARQL
//  - Wikipedia (CC BY-SA) — used as a source to write our own sentences, never copied verbatim
export const BBOX = { south: 51.36, west: -2.40, north: 51.40, east: -2.33 }; // walkable centre + edges
export const THEMES = ['roman', 'medieval', 'georgian', 'austen', 'famous-residents', 'spa-water', 'ww2', 'victorian-industrial', 'gardens-river', 'legends-ghosts', 'film-tv', 'food', 'christmas', 'halloween', 'regency-days', 'festivals', 'spring', 'summer', 'autumn'];
export const KINDS = ['building', 'plaque', 'person', 'event', 'street-name', 'detail', 'legend', 'film'];
export const ERAS = ['roman', 'medieval', 'tudor-stuart', 'georgian', 'regency', 'victorian', '20th-c', 'modern'];
// Visitor-facing themes (Mac, 2026-12-14): 6 + default + seasonal.
// gardens-river/food are tags only. Seasonal themes surface automatically
// in season (see js/facts.js SEASONAL) and are always searchable.
export const VISITOR_THEMES = [
  { id: 'surprise', n: 'Surprise me', tags: THEMES },
  { id: 'roman-waters', n: 'Roman Bath & the waters', tags: ['roman', 'spa-water'] },
  { id: 'georgian', n: 'Georgian & Regency', tags: ['georgian'] },
  { id: 'austen', n: 'Jane Austen', tags: ['austen'] },
  { id: 'famous', n: 'Famous Bathonians', tags: ['famous-residents'] },
  { id: 'hidden', n: 'Hidden history', tags: ['medieval', 'ww2', 'victorian-industrial'] },
  { id: 'legends-screen', n: 'Legends & screen', tags: ['legends-ghosts', 'film-tv'] },
  { id: 'christmas', n: 'Christmas in Bath', tags: ['christmas'] },
  { id: 'halloween', n: 'Halloween & ghosts', tags: ['halloween', 'legends-ghosts'] },
  { id: 'regency-days', n: 'Regency days', tags: ['regency-days', 'austen', 'georgian'] },
  { id: 'festivals', n: 'Festivals & music', tags: ['festivals'] }
];
export const CREDITS = [
  { name: 'Historic England — National Heritage List for England', licence: 'Open Government Licence v3.0', url: 'https://historicengland.org.uk/listing/the-list/' },
  { name: 'OpenStreetMap contributors', licence: 'ODbL 1.0', url: 'https://www.openstreetmap.org/copyright' },
  { name: 'Wikidata contributors', licence: 'CC0 1.0', url: 'https://www.wikidata.org/wiki/Wikidata:Licensing' },
  { name: 'Wikipedia contributors (background source only; facts rewritten in our own words)', licence: 'CC BY-SA 4.0', url: 'https://en.wikipedia.org/wiki/Wikipedia:Text_of_Creative_Commons_Attribution-ShareAlike_4.0_International_License' },
  { name: 'Jane Austen letters & novels (public domain)', licence: 'Public domain', url: 'https://www.gutenberg.org/ebooks/author/1260' }
];
export const UA = 'AurumFactsPipeline/1.0 (Bath guide; contact: local dev)';

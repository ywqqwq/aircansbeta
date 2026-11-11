import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const OpenCC=require('../vendor/opencc-t2cn-1.4.2.js');
const convert=OpenCC.Converter({from:'tw',to:'cn'});
export const conversion={script:'Hans',library:'opencc-js',version:'1.4.2',from:'tw',to:'cn'};
export const toSimplified=value=>convert(String(value??''));
export const normalizeLyric=value=>toSimplified(String(value??'').normalize('NFKC')).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');

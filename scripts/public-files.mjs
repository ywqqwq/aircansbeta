export const publicFiles = [
  'index.html','login.html','login.js','login.css','admin/admin.css','style.css','aurora.css','app.js','data.js','journey-editorial.js',
  'supplement-data.js','interview-data.js','tmi-additions.js','single-covers.js',
  'stage-covers.js','cover-loading.js','letters.css','letters.js','letter-images.js',
  'assets/letters/cover.png','assets/letters/logo-heart.svg','admin/index.html','admin/admin.js','admin/export.js','admin/zip.js','admin/pdf-core.js','admin/pdf-render.js','admin/pdf-export.js','_headers','_routes.json'
];
export function isPublicPath(path) {
  return publicFiles.includes(path) || /^assets\/[a-zA-Z0-9_./-]+\.(webp|png|jpg|jpeg|svg|gif|avif|woff2?)$/.test(path) && !path.split('/').includes('..');
}

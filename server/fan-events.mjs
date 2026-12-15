// One immutable entry per edition. Keep retired entries for history and merges.
// Only SHA-256 digests in spot order. Never publish the original links.
export const events = [{
  id: 'hangzhou-01', title: '太热爱杭州站', city: '杭州',
  path: '/events/hangzhou/', spots: ['1','2','3'],
  hashes: [
    '0356b7cc5ed2f224d129031175b33484e5cf21850081300a7c993a747d9d43ae',
    '0bad54d9002664c5befc14c2f66501c7d7355a83ff2c71270879b262302ee092',
    '3aa77f967c12d0f7537f33b9db337bf1a3f16c486f94eb9bb822972616e4c68b'
  ], open: true
}];

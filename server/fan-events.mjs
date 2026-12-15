// One immutable entry per edition. Keep retired entries for history and merges.
// Only SHA-256 digests in spot order. Never publish the original links.
export const events = [{
  id: 'hangzhou-01', title: '太热爱杭州站', city: '杭州',
  path: '/events/hangzhou/', spots: ['1','2','3'],
  hashes: [
    '472200715866ba1c215ea0e0ce5e961ec99fcfc643ea225bc9b217949eec6857',
    '939ba8f436bfc3982ff3ddc7791e6ebd7b115d10ac714900eea1d0657c35e8d7',
    'ab6e18760db48c248ce89b67f5ac6fa9ec01891a0d1ce48e651bf8f17b20f2f5'
  ], open: true
}];

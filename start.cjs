'use strict';
process.env.JIMI_ENABLE_SWAPS = process.env.JIMI_ENABLE_SWAPS || 'true';
process.env.JIMI_LAUNCH_SERVER = 'true';
require('./server.cjs');

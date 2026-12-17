const csv = require('./bytes.js');
exports.flatten = csv.flatten;
if (require.main === module) csv.run();

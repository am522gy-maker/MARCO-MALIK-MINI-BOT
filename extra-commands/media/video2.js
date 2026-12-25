'use strict';
module.exports = require('../../utils/ytCommand').makeYtCommand({
  name: 'video2', aliases: ['ytvideo2', 'mp42', 'ytv2'], kind: 'video',
  description: 'Find a YouTube video and send it (any length)'
});

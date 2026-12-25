'use strict';
module.exports = require('../../utils/ytCommand').makeYtCommand({
  name: 'video3', aliases: ['vid3', 'ytv3', 'mp4doc'], kind: 'video', asDocument: true,
  description: 'Find a YouTube video and send it as an MP4 file (any length, up to 2 GB)'
});

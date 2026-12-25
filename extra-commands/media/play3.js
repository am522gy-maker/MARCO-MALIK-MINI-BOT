'use strict';
module.exports = require('../../utils/ytCommand').makeYtCommand({
  name: 'play3', aliases: ['song3', 'yt3', 'mp3doc'], kind: 'audio', asDocument: true,
  description: 'Find a song on YouTube and send it as an MP3 file'
});

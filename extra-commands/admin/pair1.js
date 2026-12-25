'use strict';
/**
 * .pair1 <number>  (Server 1 command)
 * Pairing code for SERVER 1 (3X LEGENDS MINI BOT). Also available as .paircode1 / .code1
 */
const { run } = require('../../dual/pairCommand');

module.exports = {
  name: 'pair1',
  aliases: ['pairing1', 'paircode1', 'code1', 's1pair'],
  category: 'owner',
  description: 'Get a Server 1 (3X LEGENDS) pairing code for a WhatsApp number',
  usage: '.pair1 923001234567',
  async execute(sock, msg, args, extra) { return run(1, sock, msg, args, extra); }
};

'use strict';
/**
 * .pair2 <number>  (Server 1 command)
 * Pairing code for SERVER 2 (MARCO MALIK MINI BOT). Also available as .paircode2 / .code2
 */
const { run } = require('../../dual/pairCommand');

module.exports = {
  name: 'pair2',
  aliases: ['pairing2', 'paircode2', 'code2', 's2pair'],
  category: 'owner',
  description: 'Get a Server 2 (MARCO MALIK) pairing code for a WhatsApp number',
  usage: '.pair2 923001234567',
  async execute(sock, msg, args, extra) { return run(2, sock, msg, args, extra); }
};

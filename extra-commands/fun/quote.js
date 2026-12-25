const axios = require('axios');
module.exports = {
  name: 'quotes',
  aliases: ['randomquote'],
  category: 'fun',
  description: 'Get a random quote',
  usage: '.quotes',
  async execute(sock, msg, args, extra) {
    await extra.react('💡');
    try {
      const { data } = await axios.get('https://zenquotes.io/api/random', { timeout: 15000 });
      const item = Array.isArray(data) ? data[0] : data;
      if (!item?.q) throw new Error('No quote returned.');
      await extra.reply(`💡 *Quote*\n\n_"${item.q}"_\n— ${item.a || 'Unknown'}`);
      await extra.react('✅');
    } catch (e) {
      await extra.react('❌');
      await extra.reply('❌ The quote service is busy. Please try again in a moment.');
    }
  }
};

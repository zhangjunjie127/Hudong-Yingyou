const config = require("../../config.js");
Page({
  data: { title: config.title, playerUrl: config.playerUrl, playing: false, failed: false },
  play() { this.setData({ playing: true, failed: false }); },
  onPlayerError() { this.setData({ playing: false, failed: true }); },
});

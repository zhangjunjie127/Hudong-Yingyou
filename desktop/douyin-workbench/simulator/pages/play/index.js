const config = require("../../config.js");
Page({
  data: { title: config.title, playerUrl: config.playerUrl, failed: false },
  retry() { this.setData({ failed: false }); },
  onPlayerError() { this.setData({ failed: true }); },
});

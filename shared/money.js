(function (root) {
  function roundMoney(value) {
    var parts = Number(value).toString().split('e');
    return Math.round(Number(parts[0] + 'e' + ((Number(parts[1]) || 0) + 2))) / 100;
  }
  if (typeof module === 'object' && module.exports) module.exports = { roundMoney };
  else root.roundMoney = roundMoney;
})(typeof globalThis !== 'undefined' ? globalThis : this);

// PaperLab 1.x linked to /tool.html?tool=<id>. Send those to /tools/<id>/.
(function () {
  var id = new URLSearchParams(location.search).get("tool") || "";
  location.replace(/^[a-z0-9-]{1,40}$/.test(id) ? "/tools/" + id + "/" : "/tools/");
})();

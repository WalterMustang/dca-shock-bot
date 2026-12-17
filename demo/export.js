// Image export helpers shared by the Replay and Simulator tabs. Everything happens in the
// browser: an SVG is drawn onto a canvas and saved through a blob link. Nothing is uploaded.
(function () {
  "use strict";

  var WIDTH = 1200;
  var HEIGHT = 675;

  // A blob: URL for SVG text. The page's CSP allows images from 'self' and blob:.
  function svgUrl(svgText) {
    return URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml;charset=utf-8" }));
  }

  // Draw the image at `src` (same origin or blob:) on a 2x canvas and resolve with a PNG
  // blob. canvas.toBlob writes a plain PNG: no EXIF or text chunks. Rejects with a message
  // the page can show.
  function pngFromImage(src) {
    return new Promise(function (resolve, reject) {
      var image = new Image();
      image.onload = function () {
        try {
          var scale = 2;
          var canvas = document.createElement("canvas");
          canvas.width = WIDTH * scale;
          canvas.height = HEIGHT * scale;
          canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(function (blob) {
            if (blob) resolve(blob);
            else reject(new Error("This browser could not make a PNG. Use the SVG download instead."));
          }, "image/png");
        } catch (e) {
          // Pages opened from a file:// path cannot export a canvas in some browsers.
          reject(new Error("PNG export needs the page served over http(s). Use the SVG download instead."));
        }
      };
      image.onerror = function () { reject(new Error("The image could not be loaded. Use the SVG download instead.")); };
      image.src = src;
    });
  }

  // Save a blob under a file name through a temporary link.
  function save(blob, fileName) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
  }

  window.DcaExport = { svgUrl: svgUrl, pngFromImage: pngFromImage, save: save };
})();

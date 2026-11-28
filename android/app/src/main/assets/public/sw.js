/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "1872c500de691dce40960bb85481de07"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "2e08f61cfa5a7b1c56c8d1a6838c6b72"
  }, {
    "url": "pwa-512x512.png",
    "revision": "dfe98b74906b94dd0a45a640f71f247f"
  }, {
    "url": "pwa-192x192.png",
    "revision": "50a6978b4a6bd0cca0e1c5bf1c4408fa"
  }, {
    "url": "index.html",
    "revision": "f1dbf24afd2c8dc03c34d570de30c132"
  }, {
    "url": "icon.svg",
    "revision": "c2216259bfd0fde6ce7d2f474d620181"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "cf2c863987d5409586e9c73413676047"
  }, {
    "url": "src/assets/images/bg_gojek_mandiri_mobile_1795866226532.jpg",
    "revision": "eff66f991442bf622b41931c9285ffc8"
  }, {
    "url": "src/assets/images/bg_gojek_mandiri_1795863702224.jpg",
    "revision": "7736bde83e2c4a3d39e980a09b75ed8c"
  }, {
    "url": "assets/index-gAO1F_FG.js",
    "revision": null
  }, {
    "url": "assets/index-CxjkudzO.css",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "cf2c863987d5409586e9c73413676047"
  }, {
    "url": "icon.svg",
    "revision": "c2216259bfd0fde6ce7d2f474d620181"
  }, {
    "url": "pwa-192x192.png",
    "revision": "50a6978b4a6bd0cca0e1c5bf1c4408fa"
  }, {
    "url": "pwa-512x512.png",
    "revision": "dfe98b74906b94dd0a45a640f71f247f"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "2e08f61cfa5a7b1c56c8d1a6838c6b72"
  }, {
    "url": "manifest.webmanifest",
    "revision": "5fcd09ed37de7994ad41105cf492f3b7"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));

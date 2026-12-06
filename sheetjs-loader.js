/* 부서 지표와 현장 인계가 함께 쓰는 기기 내 엑셀 작성기. */
(function () {
  "use strict";
  const asset = new URL("vendor/office/xlsx.mini.min.js", document.currentScript.src).href;
  let loading;
  window.loadRenewSheetJS = function () {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = asset;
        script.onload = () => window.XLSX ? resolve(window.XLSX) : script.onerror();
        script.onerror = () => { script.remove(); reject(new Error("엑셀 작성기를 불러오지 못했습니다.")); };
        document.head.append(script);
      }).catch((error) => { loading = null; throw error; });
    }
    return loading;
  };
})();

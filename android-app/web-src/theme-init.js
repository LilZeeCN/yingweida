if (window.AndroidApp?.isAndroidApp?.()) {
  const viewport = document.querySelector('meta[name="viewport"]');
  viewport.content += ", minimum-scale=1, maximum-scale=1, user-scalable=no";
  document.documentElement.classList.add("native-app");
}

try {
  var savedScheme = localStorage.getItem("sparkread-color-scheme-mode") === "system"
    ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : localStorage.getItem("sparkread-color-scheme");
  if (savedScheme === "light" || savedScheme === "dark") {
    document.querySelector('meta[name="color-scheme"]').content = savedScheme;
    document.documentElement.dataset.theme = savedScheme;
  }
} catch (e) {}

// Escolhe, na resposta do GitHub, a versão nova para o celular. Função pura, para testar.
export function escolherVersao(lista, origem) {
  const v = lista.find(x => !x.draft && !x.prerelease && /^v?\d+(\.\d+){1,3}$/.test(x.tag_name) && x.assets?.some(a => a.name.endsWith('.apk')));
  if (!v) return { ultima: null };
  const ultima = v.tag_name.replace(/^v/, ''), a = v.assets.find(x => x.name === `DoContratoAChave-${ultima}.apk`), sha256 = String(a?.digest || '').match(/^sha256:([a-f0-9]{64})$/i)?.[1].toLowerCase();
  return { ultima, url: v.html_url, arquivo: a && sha256 && String(a.browser_download_url).startsWith(origem) ? { url: a.browser_download_url, sha256 } : null };
}

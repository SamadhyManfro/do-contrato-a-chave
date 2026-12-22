"""Recalcula um .xlsx com o motor do ONLYOFFICE Desktop Editors (Windows), sem abrir janela."""
import os
import subprocess
import tempfile
from xml.sax.saxutils import escape

CONVERSOR = r'C:\Program Files\ONLYOFFICE\DesktopEditors\converter'
FONTES = os.path.join(os.environ.get('LOCALAPPDATA', ''), r'ONLYOFFICE\DesktopEditors\data\fonts')


def recalcular(entrada, saida):
    """Abre `entrada` no motor do ONLYOFFICE, calcula as fórmulas e grava em `saida`."""
    if os.path.exists(saida):
        os.remove(saida)  # nunca conferir um resultado antigo
    with tempfile.TemporaryDirectory(prefix='dcc-oo-') as tmp:
        os.makedirs(os.path.join(tmp, 'changes'))
        with open(os.path.join(tmp, 'changes', 'changes0.json'), 'w') as f:
            f.write('[]')
        meio = os.path.join(tmp, 'Editor.bin')
        # 8194 = formato interno do editor; 257 = xlsx. "FromChanges" faz o editor carregar e calcular a planilha.
        for de, para, formato, extra in [(entrada, meio, 8194, ''), (meio, saida, 257, '<m_bFromChanges>true</m_bFromChanges>')]:
            params = os.path.join(tmp, f'{formato}.xml')
            with open(params, 'w', encoding='utf-8') as f:
                f.write('<?xml version="1.0" encoding="utf-8"?><TaskQueueDataConvert>'
                        f'<m_sFileFrom>{escape(os.path.abspath(de))}</m_sFileFrom><m_sFileTo>{escape(os.path.abspath(para))}</m_sFileTo>'
                        f'<m_nFormatTo>{formato}</m_nFormatTo><m_sFontDir>{escape(FONTES)}</m_sFontDir>'
                        f'<m_sAllFontsPath>{escape(os.path.join(FONTES, "AllFonts.js"))}</m_sAllFontsPath>'
                        f'<m_sTempDir>{escape(tmp)}</m_sTempDir><m_bIsNoBase64>true</m_bIsNoBase64>{extra}</TaskQueueDataConvert>')
            r = subprocess.run([os.path.join(CONVERSOR, 'x2t.exe'), params], cwd=CONVERSOR, capture_output=True, text=True, timeout=600)
            if r.returncode or not os.path.exists(para):
                raise RuntimeError(f'ONLYOFFICE falhou (código {r.returncode}): {r.stdout}{r.stderr}')
    return saida

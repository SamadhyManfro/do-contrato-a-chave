"""Recalcula a planilha de teste no LibreOffice (Windows) e lista erros de fórmula e valores-chave.
Uso: python planilha/verificar.py"""
import os
import subprocess
import sys
import tempfile

from openpyxl import load_workbook

SOFFICE = r'C:\Program Files\LibreOffice\program\soffice.exe'
AQUI = os.path.dirname(os.path.abspath(__file__))
ENTRADA = os.path.join(AQUI, 'Do-Contrato-a-Chave-TESTE.xlsx')
saida_dir = os.path.join(tempfile.gettempdir(), 'dcc-recalc')
os.makedirs(saida_dir, exist_ok=True)
perfil = 'file:///' + os.path.join(saida_dir, 'perfil').replace('\\', '/')
subprocess.run([SOFFICE, f'-env:UserInstallation={perfil}', '--headless', '--norestore',
                '--convert-to', 'xlsx:Calc MS Excel 2007 XML', '--outdir', saida_dir, ENTRADA],
               check=True, capture_output=True, timeout=600)
calc = os.path.join(saida_dir, os.path.basename(ENTRADA))
wb = load_workbook(calc, data_only=True)
wf = load_workbook(ENTRADA)  # fórmulas originais, para contar
erros, total = {}, 0
for ws in wf.worksheets:
    wv = wb[ws.title]
    for row in ws.iter_rows():
        for c in row:
            if isinstance(c.value, str) and c.value.startswith('='):
                total += 1
                v = wv[c.coordinate].value
                if isinstance(v, str) and v.startswith('#'):
                    erros.setdefault(v, []).append(f'{ws.title}!{c.coordinate}')
print(f'fórmulas: {total}  erros: {sum(len(v) for v in erros.values())}')
for tipo, onde in erros.items():
    print(f'  {tipo}: {len(onde)} -> {onde[:12]}')
# valores para conferir com o app
def v(aba, cel):
    return wb[aba][cel].value
print('--- Painel')
for col in 'ABCDEF':
    print(f'  {v("Painel", col + "4")}: {v("Painel", col + "5")}')
print('--- Parcelas (primeiras abertas)')
p = wb['Parcelas']
mostradas = 0
for r in range(2, 60):
    if p[f'K{r}'].value in ('Prevista', 'Estimada', 'Em aberto') and mostradas < 5:
        print(f'  {p[f"C{r}"].value:%m/%Y} {p[f"B{r}"].value:8} base={p[f"D{r}"].value} fator={p[f"M{r}"].value:.6f} corrigido={p[f"J{r}"].value:.2f} {p[f"K{r}"].value}')
        mostradas += 1
print('--- Níveis (taxas)')
n = wb['Níveis']
for col in range(2, 35):
    chave = n.cell(1, col).value
    if chave in ('CUB_SC', 'IGPM', 'CDI', 'TR', 'CUB_SP'):
        print(f'  {chave}: último={n.cell(4, col).value} taxa={n.cell(5, col).value}')
print('--- Análise')
for r in range(11, 38):
    if wb['Análise'][f'A{r}'].value:
        print(f'  {wb["Análise"][f"A{r}"].value}: {wb["Análise"][f"B{r}"].value}')
print('--- Comparação')
for r in range(5, 9):
    print('  ', [v('Comparação', c + str(r)) for c in 'ABCDE'])
print('--- Financiamento')
for r in range(4, 13):
    print(f'  {v("Financiamento", f"D{r}")}: SAC={v("Financiamento", f"E{r}")} Price={v("Financiamento", f"F{r}")}')
# TIR conferida em Python (XIRR) a partir dos fluxos recalculados
import datetime as dt
def xirr(fluxos):
    t0 = min(d for d, _ in fluxos)
    f = lambda r: sum(x / (1 + r) ** ((d - t0).days / 365) for d, x in fluxos)
    lo, hi = -0.9, 5.0
    for _ in range(200):
        m = (lo + hi) / 2
        if f(m) > 0: lo = m
        else: hi = m
    return m
sel = wb['Análise']['B3'].value
fl = []
for r in range(2, 602):
    if p[f'A{r}'].value == sel and p[f'K{r}'].value == 'Pago':
        fl.append((p[f'AK{r}'].value, -p[f'L{r}'].value))
cu = wb['Custos']
for r in range(2, 302):
    if cu[f'A{r}'].value == sel and cu[f'E{r}'].value:
        fl.append((cu[f'B{r}'].value, -cu[f'E{r}'].value))
fl.append((wb['Análise']['F6'].value, wb['Análise']['B17'].value))
print(f'TIR em Python: {xirr(fl):.6f}  | planilha: {wb["Análise"]["B23"].value}')
sys.exit(1 if erros else 0)

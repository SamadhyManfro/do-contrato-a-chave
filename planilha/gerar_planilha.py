"""Gera a planilha "Do Contrato à Chave" (.xlsx) para subir no Google Drive e abrir como Planilha Google.

Uso:  python planilha/gerar_planilha.py            -> planilha/Do-Contrato-a-Chave.xlsx (índices por IMPORTDATA)
      python planilha/gerar_planilha.py --teste    -> cópia com os índices colados (para recalcular no LibreOffice)

A planilha replica a lógica do app (src/renderer/engine.js): correção pelo índice com mês-base e defasagem,
troca de índice após as chaves, projeção dos meses sem índice, previsão, TIR, comparação com o CDI,
IR estimado na venda e simulação SAC x Price.
"""
import csv
import datetime as dt
import os
import sys

from openpyxl import Workbook
from openpyxl.chart import BarChart, LineChart, Reference
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

TESTE = '--teste' in sys.argv
AQUI = os.path.dirname(os.path.abspath(__file__))
SAIDA = os.path.join(AQUI, 'Do-Contrato-a-Chave-TESTE.xlsx' if TESTE else 'Do-Contrato-a-Chave.xlsx')
CSV_LOCAL = os.path.join(AQUI, '..', 'indices', 'indices.csv')
URL_INDICES = 'https://raw.githubusercontent.com/SamadhyManfro/do-contrato-a-chave/main/indices/indices.csv'

# ---------- estilo ----------
AZUL = '185FA5'
FONTE = 'Arial'
f_normal = Font(name=FONTE, size=10)
f_negrito = Font(name=FONTE, size=10, bold=True)
f_titulo = Font(name=FONTE, size=16, bold=True, color=AZUL)
f_sub = Font(name=FONTE, size=10, italic=True, color='5F6670')
f_cab = Font(name=FONTE, size=10, bold=True, color='FFFFFF')
f_kpi = Font(name=FONTE, size=14, bold=True)
fill_cab = PatternFill('solid', fgColor=AZUL)
fill_entrada = PatternFill('solid', fgColor='FFF7D6')   # amarelo claro: você preenche
fill_calc = PatternFill('solid', fgColor='EEF2F7')      # cinza-azulado: calculado, não editar
fill_kpi = PatternFill('solid', fgColor='EAF2FB')
linha_fina = Side(style='thin', color='D3DAE3')
borda = Border(left=linha_fina, right=linha_fina, top=linha_fina, bottom=linha_fina)
BRL = '"R$" #,##0.00'
BRL0 = '"R$" #,##0'
BRL_OCULTA_ZERO = '"R$" #,##0.00;-"R$" #,##0.00;""'
DATA = 'dd/mm/yyyy'
MES = 'mm/yyyy'
PCT = '0.00%'
PCT_AM = '0.000%'

N_IMOVEIS = 20
N_PARCELAS = 600
N_CUSTOS = 300
N_MESES = 468            # jan/2012 a dez/2050 na aba Níveis
N0 = 2012 * 12           # índice interno de jan/2012 (ano*12 + mês - 1)

# chaves lidas do CSV pelo nome da coluna (RO e SE saem vazias no CSV, por isso ficam nas manuais)
UFS_CUB = ['AC', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MG', 'PR', 'PB', 'PA', 'PE', 'PI', 'RN', 'RJ', 'RR', 'SC']
CHAVES_AUTO = ['INCC_DI', 'INCC_M', 'IPCA', 'IGPM', 'CDI', 'TR'] + [f'CUB_{u}' for u in UFS_CUB]
CHAVES_MANUAIS = ['CUB_SP', 'CUB_RS', 'CUB_MS', 'CUB_AL', 'CUB_TO', 'CUB_RO', 'CUB_SE', 'CUB_AP']
TODAS = CHAVES_AUTO + CHAVES_MANUAIS
COL_FIM_NIVEIS = get_column_letter(1 + len(TODAS))     # B..AG
NIV_DADOS = f"'Níveis'!$B$8:${COL_FIM_NIVEIS}${7 + N_MESES}"
NIV_CHAVES = f"'Níveis'!$B$1:${COL_FIM_NIVEIS}$1"

TIPOS = ['Mensal', 'Balão', 'Chaves', 'Entrada / sinal', 'Financiamento', 'Outro']
UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO']
IND_OBRA = ['CUB', 'INCC-DI', 'INCC-M', 'IPCA', 'IGP-M', 'Sem correção']
IND_POS = ['IPCA', 'IGP-M', 'INCC-DI', 'INCC-M', 'Mesmo da obra', 'Sem correção']
ISENCOES = ['Nenhuma', 'Único imóvel até R$ 440 mil', 'Comprar outro em 180 dias']
CATEGORIAS = ['ITBI', 'Escritura', 'Registro em cartório', 'Taxa de assessoria / SATI', 'Corretagem na compra', 'Condomínio', 'IPTU',
              'Taxa de evolução de obra', 'Seguro', 'Reforma / acabamento', 'Mobília', 'Taxa de cessão', 'Outro']


def L(chave, n):
    """Nível do índice `chave` no mês interno `n` (fórmula). Sem índice = 1."""
    return (f'IF({chave}="",1,IFERROR(INDEX({NIV_DADOS},MAX(1,MIN({N_MESES},({n})-{N0 - 1})),'
            f'MATCH({chave},{NIV_CHAVES},0)),1))')


def n_de(data):
    return f'(YEAR({data})*12+MONTH({data})-1)'


def ym_para_n(ym):
    return f'(INT({ym}/100)*12+MOD({ym},100)-1)'


def chave_de(nome_indice, uf):
    return (f'IF({nome_indice}="CUB","CUB_"&{uf},IF({nome_indice}="INCC-DI","INCC_DI",IF({nome_indice}="INCC-M","INCC_M",'
            f'IF({nome_indice}="IGP-M","IGPM",IF({nome_indice}="IPCA","IPCA","")))))')


def cabecalho(ws, linha, titulos, larguras=None, altura=34):
    for i, t in enumerate(titulos, start=1):
        c = ws.cell(row=linha, column=i, value=t)
        c.font, c.fill, c.border = f_cab, fill_cab, borda
        c.alignment = Alignment(wrap_text=True, vertical='center')
    if larguras:
        for i, w in enumerate(larguras, start=1):
            ws.column_dimensions[get_column_letter(i)].width = w
    ws.row_dimensions[linha].height = altura


def quebrar(ws, faixa):
    """Texto longo quebra linha dentro da célula em vez de vazar ou ser cortado."""
    for linha in ws[faixa]:
        for c in linha:
            c.alignment = Alignment(wrap_text=True, vertical='center', horizontal=c.alignment.horizontal)


def estilo(c, fmt=None, fill=None, fonte=f_normal):
    c.font = fonte
    if fmt:
        c.number_format = fmt
    if fill:
        c.fill = fill
    c.border = borda


def lista(ws_listas, col, titulo, itens):
    ws_listas.cell(row=1, column=col, value=titulo).font = f_negrito
    for i, v in enumerate(itens, start=2):
        ws_listas.cell(row=i, column=col, value=v)
    letra = get_column_letter(col)
    return f'=Listas!${letra}$2:${letra}${1 + len(itens)}'


def validar(ws, faixa, formula):
    dv = DataValidation(type='list', formula1=formula, allow_blank=True, showErrorMessage=True,
                        errorTitle='Valor inválido', error='Escolha um item da lista.')
    ws.add_data_validation(dv)
    dv.add(faixa)


wb = Workbook()

# ================= Como usar =================
ws = wb.active
ws.title = 'Como usar'
ws.sheet_view.showGridLines = False
ws.column_dimensions['A'].width = 3
ws.column_dimensions['B'].width = 120
textos = [
    ('Do Contrato à Chave', f_titulo),
    ('Acompanhamento de imóveis comprados na planta: parcelas corrigidas pelo índice do contrato, previsão, financiamento, IR e rentabilidade.', f_sub),
    ('', None),
    ('Primeiros passos', f_negrito),
    ('1. Abra a aba Imóveis e cadastre cada imóvel numa linha (apague a linha de exemplo).', None),
    ('2. Na aba Parcelas, uma linha por parcela: entrada, mensais, balões e chaves. "Valor-base" é o valor escrito no contrato.', None),
    ('3. Ao pagar, preencha "Pago em" e "Valor pago" (o valor exato do boleto). O status muda sozinho.', None),
    ('Se você envia dinheiro do exterior, anote na aba Remessas os euros enviados e os reais recebidos: ela calcula a cotação.', None),
    ('4. Painel, Previsão e Análise e IR se atualizam sozinhos. Financiamento é um simulador independente.', None),
    ('', None),
    ('Cores', f_negrito),
    ('Células em amarelo claro: você preenche.   Células em cinza-azulado: calculadas, não edite.', None),
    ('Colunas ocultas nas abas Parcelas, Custos e Imóveis guardam cálculos intermediários.', None),
    ('', None),
    ('Índices (atualização automática)', f_negrito),
    ('A aba Índices importa todo dia, do projeto no GitHub, o CUB/m² R8-N de cada estado (CBIC) e INCC-DI, INCC-M, IPCA, IGP-M, CDI, TR e euro (Banco Central), e bitcoin (Mercado Bitcoin).', None),
    ('Na primeira vez, o Google pode pedir para "Permitir acesso" a dados externos: clique em Permitir.', None),
    ('SP, RS, MS, AL, TO, RO, SE e AP não têm o CUB R8-N no site da CBIC: digite os valores mensais (R$/m²) na aba Índices manuais.', None),
    ('Meses sem índice publicado são projetados pela média dos últimos 12 meses (ou taxa fixa, na aba Configurações), com cenários otimista/base/pessimista.', None),
    ('', None),
    ('Como funciona a correção', f_negrito),
    ('Valor corrigido = valor-base × (índice do mês do vencimento menos a defasagem ÷ índice do mês-base). Após as chaves, o índice pode mudar e somar juros mensais.', None),
    ('Status "Estimada" = usa índice ainda não publicado (projetado). "Em aberto" = vencimento já passou e não foi marcado como pago.', None),
    ('', None),
    ('Imposto de Renda e financiamento', f_negrito),
    ('O IR é uma estimativa para pessoa física residente: alíquota de 15% a 22,5% por faixas (Lei 13.259/2016), fator de redução FR2 (Lei 11.196/2005, art. 40) e isenções.', None),
    ('Confirme com um contador. O cálculo oficial é feito no programa GCAP da Receita Federal.', None),
    ('O simulador de financiamento é uma comparação de cenários, não uma proposta de crédito. Seguros e tarifa são valores de referência: use os da proposta do banco.', None),
    ('', None),
    ('Comentários e sugestões', f_negrito),
    ('Use os comentários do Google Planilhas ou abra uma Issue em https://github.com/SamadhyManfro/do-contrato-a-chave/issues', None),
]
for i, (t, fonte) in enumerate(textos, start=2):
    c = ws.cell(row=i, column=2, value=t)
    c.font = fonte or f_normal
    c.alignment = Alignment(wrap_text=True, vertical='top')

# ================= Listas (oculta) =================
wl = wb.create_sheet('Listas')
V_TIPOS = lista(wl, 1, 'Tipos', TIPOS)
V_UFS = lista(wl, 2, 'UF', UFS)
V_OBRA = lista(wl, 3, 'Índice da obra', IND_OBRA)
V_POS = lista(wl, 4, 'Índice após as chaves', IND_POS)
V_SIMNAO = lista(wl, 5, 'Sim/Não', ['Sim', 'Não'])
V_ISENCAO = lista(wl, 6, 'Isenção', ISENCOES)
V_CATEG = lista(wl, 7, 'Categorias', CATEGORIAS)
V_CENARIO = lista(wl, 8, 'Cenário', ['Base', 'Otimista', 'Pessimista'])
V_METODO = lista(wl, 9, 'Método', ['Média dos últimos 12 meses', 'Taxa fixa'])
wl.cell(row=1, column=10, value='Imóveis (Previsão)').font = f_negrito
wl.cell(row=2, column=10, value='Todos')
for i in range(N_IMOVEIS):
    wl.cell(row=3 + i, column=10, value=f'=IF(Imóveis!A{2 + i}="","",Imóveis!A{2 + i})')
V_IMOVEIS = f'=Imóveis!$A$2:$A${1 + N_IMOVEIS}'
V_IMOVEIS_TODOS = f'=Listas!$J$2:$J${2 + N_IMOVEIS}'
wl.sheet_state = 'hidden'

# ================= Configurações =================
wc = wb.create_sheet('Configurações')
wc.column_dimensions['A'].width = 46
wc.column_dimensions['B'].width = 52
wc.column_dimensions['C'].width = 62
wc['A1'] = 'Configurações'
wc['A1'].font = f_titulo
linhas_cfg = [
    (3, 'Data de hoje', '=TODAY()', DATA, False),
    (4, 'Mês atual (número interno, não altere)', '=YEAR(B3)*12+MONTH(B3)-1', '0', False),
    (7, 'Cenário dos índices projetados', 'Base', None, True),
    (8, 'Multiplicador do cenário', '=IF(B7="Otimista",0.5,IF(B7="Pessimista",1.5,1))', '0.0"x"', False),
    (10, 'Método de projeção', 'Média dos últimos 12 meses', None, True),
    (20, 'Corretagem padrão na simulação de venda', 0.06, PCT, True),
    (21, 'Avisar vencimentos com antecedência de (dias)', 30, '0', True),
    (22, 'Endereço dos índices (CSV publicado no GitHub)', URL_INDICES, None, True),
]
for linha, rot, val, fmt, entrada in linhas_cfg:
    wc.cell(row=linha, column=1, value=rot).font = f_normal
    c = wc.cell(row=linha, column=2, value=val)
    estilo(c, fmt, fill_entrada if entrada else fill_calc)
wc['C7'] = 'Otimista = metade da inflação projetada; Pessimista = 1,5×'
wc['C10'] = 'Taxa fixa usa a tabela abaixo (vazio = média)'
wc['A11'] = 'Índice'
wc['B11'] = 'Taxa fixa (% ao ano)'
for c in (wc['A11'], wc['B11']):
    c.font, c.fill = f_cab, fill_cab
for i, k in enumerate(['CUB', 'INCC_DI', 'INCC_M', 'IPCA', 'IGPM', 'CDI', 'TR'], start=12):
    wc.cell(row=i, column=1, value=k).font = f_normal
    estilo(wc.cell(row=i, column=2), PCT, fill_entrada)
for c in ('C7', 'C10'):
    wc[c].font = f_sub
quebrar(wc, 'B22:B22')
wc.row_dimensions[22].height = 30
validar(wc, 'B7', V_CENARIO)
validar(wc, 'B10', V_METODO)

# ================= Índices (importados) =================
wi = wb.create_sheet('Índices')
if TESTE:
    with open(CSV_LOCAL, encoding='utf-8') as fh:
        for r, linha in enumerate(csv.reader(fh), start=1):
            for col, v in enumerate(linha, start=1):
                wi.cell(row=r, column=col, value=(int(v) if v.lstrip('-').isdigit() else (v if v != '' else None)))
else:
    wi['A1'] = '=IMPORTDATA(Configurações!$B$22)'
wi.freeze_panes = 'B4'
for col in range(1, 2 + 27):
    wi.column_dimensions[get_column_letter(col)].width = 12

# ================= Índices manuais =================
wm = wb.create_sheet('Índices manuais')
wm['A1'] = 'Mês'
wm['A1'].font, wm['A1'].fill = f_cab, fill_cab
for i, k in enumerate(CHAVES_MANUAIS, start=2):
    c = wm.cell(row=1, column=i, value=k)
    c.font, c.fill = f_cab, fill_cab
    wm.column_dimensions[get_column_letter(i)].width = 14
for r in range(N_MESES):
    ano, mes = divmod(N0 + r, 12)
    wm.cell(row=2 + r, column=1, value=ano * 100 + mes + 1).font = f_normal
    for col in range(2, 2 + len(CHAVES_MANUAIS)):
        estilo(wm.cell(row=2 + r, column=col), '#,##0.00', fill_entrada)
NOTA_M = get_column_letter(3 + len(CHAVES_MANUAIS))
wm[f'{NOTA_M}1'] = 'Digite o CUB/m² (R$) de cada mês na coluna do estado (linha do mês AAAAMM). Pode renomear o cabeçalho para outro índice no formato de nível, como CUB_XX.'
wm[f'{NOTA_M}1'].font = f_sub
wm.column_dimensions[NOTA_M].width = 80
wm.row_dimensions[1].height = 34
quebrar(wm, f'A1:{NOTA_M}1')
wm.freeze_panes = 'B2'
wm.column_dimensions['A'].width = 10

# ================= Níveis (calculada) =================
wn = wb.create_sheet('Níveis')
SRC_AUTO = "'Índices'!$A$4:$AZ$700"
SRC_MAN = f"'Índices manuais'!$A$2:${get_column_letter(1 + len(CHAVES_MANUAIS))}${1 + N_MESES}"
rotulos = ['chave', 'coluna na fonte', 'primeiro mês', 'último mês', 'taxa mensal projetada', 'primeiro valor', 'Mês (AAAAMM)']
for i, t in enumerate(rotulos, start=1):
    wn.cell(row=i, column=1, value=t).font = f_negrito
for j, chave in enumerate(TODAS):
    col = 2 + j
    L_ = get_column_letter(col)
    manual = chave in CHAVES_MANUAIS
    src = SRC_MAN if manual else SRC_AUTO
    if manual:
        letra_m = get_column_letter(2 + CHAVES_MANUAIS.index(chave))
        wn.cell(row=1, column=col, value=f"='Índices manuais'!{letra_m}1")
        wn.cell(row=2, column=col, value=f"=IFERROR(MATCH({L_}1,'Índices manuais'!$A$1:${get_column_letter(1 + len(CHAVES_MANUAIS))}$1,0),\"\")")
        faixa = f"'Índices manuais'!{letra_m}$2:{letra_m}${1 + N_MESES}"
        meses = f"'Índices manuais'!$A$2:$A${1 + N_MESES}"
        wn.cell(row=3, column=col, value=f'=_xlfn.MINIFS({meses},{faixa},"<>")')
        wn.cell(row=4, column=col, value=f'=_xlfn.MAXIFS({meses},{faixa},"<>")')
    else:
        wn.cell(row=1, column=col, value=chave)
        wn.cell(row=2, column=col, value=f"=IFERROR(MATCH({L_}1,'Índices'!$A$1:$AZ$1,0),\"\")")
        wn.cell(row=3, column=col, value=f"=IF({L_}2=\"\",0,N(INDEX('Índices'!$A$2:$AZ$2,{L_}2)))")
        wn.cell(row=4, column=col, value=f"=IF({L_}2=\"\",0,N(INDEX('Índices'!$A$3:$AZ$3,{L_}2)))")
    linha_de = lambda ym: f'({ym_para_n(ym)}-{N0 - 1})'
    base = (f'IFERROR((INDEX({src},{linha_de(L_ + "$4")},{L_}$2)/INDEX({src},{linha_de(L_ + "$4")}-12,{L_}$2))^(1/12)-1,0.004)')
    fixa = (f'IFERROR(INDEX(Configurações!$B$12:$B$18,MATCH(IF(LEFT({L_}$1,4)="CUB_","CUB",{L_}$1),Configurações!$A$12:$A$18,0)),"")')
    wn.cell(row=5, column=col, value=(
        f'=IF(OR({L_}$2="",{L_}$4=0),0,IF(AND(Configurações!$B$10="Taxa fixa",{fixa}<>""),(1+{fixa})^(1/12)-1,{base})'
        f'*IF({L_}$1="CDI",1,Configurações!$B$8))'))
    wn.cell(row=6, column=col, value=f'=IF({L_}$4=0,"",INDEX({src},{linha_de(L_ + "$3")},{L_}$2))')
    for r in range(N_MESES):
        lr = 8 + r
        wn.cell(row=lr, column=col, value=(
            f'=IF({L_}$4=0,"",IF(INDEX({src},ROW()-7,{L_}$2)<>"",INDEX({src},ROW()-7,{L_}$2),'
            f'IF($A{lr}<{L_}$3,{L_}$6,N({L_}{lr - 1})*(1+{L_}$5))))'))
        wn.cell(row=lr, column=col).number_format = '#,##0'
        wn.cell(row=lr, column=col).font = f_normal
for r in range(N_MESES):
    ano, mes = divmod(N0 + r, 12)
    wn.cell(row=8 + r, column=1, value=ano * 100 + mes + 1)
wn.freeze_panes = 'B8'
wn.column_dimensions['A'].width = 26
for col in range(2, 2 + len(TODAS)):
    wn.column_dimensions[get_column_letter(col)].width = 13
for r in (3, 4):
    for col in range(2, 2 + len(TODAS)):
        wn.cell(row=r, column=col).number_format = '0'
for col in range(2, 2 + len(TODAS)):
    wn.cell(row=5, column=col).number_format = PCT_AM

# ================= Imóveis =================
wim = wb.create_sheet('Imóveis', 1)
cols_im = ['Nome do imóvel', 'UF', 'Construtora', 'Valor total do contrato (R$)', 'Data do contrato', 'Índice da obra',
           'Mês-base do índice', 'Defasagem (meses)', 'Mês das chaves', 'Índice após as chaves', 'Juros após as chaves (% a.m.)',
           'Dia do vencimento', 'Valor de mercado (avaliação)', 'Data da avaliação', 'Vendido em', 'Valor de venda',
           'Corretagem paga na venda', 'Outros custos da venda', 'Saldo quitado na venda (opcional)', 'IR pago (opcional)',
           'Isenção do IR', 'Valor reinvestido (180 dias)',
           # calculadas
           'chave obra', 'chave pós', 'n base', 'n chaves', 'n venda', 'n fim', 'n contrato', 'último índice obra (n)',
           'último índice pós (n)', 'Valor do contrato corrigido', 'Soma das parcelas (valor-base)', 'Conferência']
larg_im = [32, 7, 26, 18, 13, 15, 13, 13, 13, 16, 16, 14, 18, 13, 13, 18, 18, 18, 20, 16, 32, 18] + [10] * 9 + [18, 18, 48]
cabecalho(wim, 1, cols_im, larg_im, 48)
fmt_im = [None, None, None, BRL, DATA, None, MES, '0', MES, None, PCT, '0', BRL, DATA, DATA, BRL, BRL, BRL, BRL, BRL, None, BRL]
for r in range(2, 2 + N_IMOVEIS):
    for col, fmt in enumerate(fmt_im, start=1):
        estilo(wim.cell(row=r, column=col), fmt, fill_entrada)
    f = {
        'W': f'=IF(A{r}="","",{chave_de(f"F{r}", f"B{r}")})',
        'X': f'=IF(A{r}="","",IF(J{r}="Mesmo da obra",W{r},{chave_de(f"J{r}", f"B{r}")}))',
        'Y': f'=IF(G{r}="","",{n_de(f"G{r}")})',
        'Z': f'=IF(I{r}="",99999,{n_de(f"I{r}")})',
        'AA': f'=IF(O{r}="",99999,{n_de(f"O{r}")})',
        'AB': f'=MIN(AA{r},Configurações!$B$4)',
        'AC': f'=IF(E{r}="","",{n_de(f"E{r}")})',
        'AD': f'=IF(W{r}="",99999,IFERROR({ym_para_n(f"INDEX({chr(39)}Níveis{chr(39)}!$B$4:${COL_FIM_NIVEIS}$4,MATCH(W{r},{NIV_CHAVES},0))")},-1))',
        'AE': f'=IF(X{r}="",99999,IFERROR({ym_para_n(f"INDEX({chr(39)}Níveis{chr(39)}!$B$4:${COL_FIM_NIVEIS}$4,MATCH(X{r},{NIV_CHAVES},0))")},-1))',
        'AF': f'=IF(OR(A{r}="",Y{r}=""),IF(A{r}="","",D{r}),D{r}*{L(f"W{r}", f"MIN(AB{r},Z{r})-H{r}")}/{L(f"W{r}", f"Y{r}")})',
        'AG': f'=IF(A{r}="","",SUMIFS(Parcelas!$D$2:$D${1 + N_PARCELAS},Parcelas!$A$2:$A${1 + N_PARCELAS},A{r}))',
        'AH': (f'=IF(A{r}="","",IF(AND(N(D{r})>0,COUNTIFS(Parcelas!$A$2:$A${1 + N_PARCELAS},A{r},Parcelas!$B$2:$B${1 + N_PARCELAS},"Financiamento")=0,ABS(N(AG{r})-D{r})*100>D{r}),"Parcelas somam "&TEXT(AG{r},"#,##0")&": confira",'
               f'IF(OR(AD{r}<0,AE{r}<0),"Índice sem dados: preencha Índices manuais",IF(G{r}="","Falta o mês-base","OK"))))'),
    }
    for letra, formula in f.items():
        c = wim[f'{letra}{r}']
        c.value = formula
        estilo(c, BRL if letra in ('AF', 'AG') else ('0' if letra in ('Y', 'Z', 'AA', 'AB', 'AC', 'AD', 'AE') else None), fill_calc)
validar(wim, f'B2:B{1 + N_IMOVEIS}', V_UFS)
validar(wim, f'F2:F{1 + N_IMOVEIS}', V_OBRA)
validar(wim, f'J2:J{1 + N_IMOVEIS}', V_POS)
validar(wim, f'U2:U{1 + N_IMOVEIS}', V_ISENCAO)
for letra in ['W', 'X', 'Y', 'Z', 'AA', 'AB', 'AC', 'AD', 'AE']:
    wim.column_dimensions[letra].hidden = True
for faixa in ('A2:A', 'C2:C', 'AH2:AH'):
    quebrar(wim, f'{faixa}{1 + N_IMOVEIS}')
wim.freeze_panes = 'B2'
wim.conditional_formatting.add(f'AH2:AH{1 + N_IMOVEIS}', FormulaRule(formula=['AND(AH2<>"",AH2<>"OK")'], font=Font(color='C62F30', bold=True)))

# exemplo
hoje = dt.date.today()
ex = {'A': 'Exemplo — apague esta linha', 'B': 'SC', 'C': 'Construtora Exemplo', 'D': 650000, 'E': dt.date(2025, 10, 15),
      'F': 'CUB', 'G': dt.date(2025, 9, 1), 'H': 1, 'I': dt.date(2028, 10, 1), 'J': 'IGP-M', 'K': 0, 'L': 10,
      'U': 'Nenhuma'}
for k, v in ex.items():
    wim[f'{k}2'] = v

# ================= Parcelas =================
wp = wb.create_sheet('Parcelas', 2)
cols_p = ['Imóvel', 'Tipo', 'Vencimento', 'Valor-base (R$)', 'Corrigir pelo índice?', 'Pago em', 'Valor pago (R$)', 'Descrição',
          'Link do comprovante (Drive)', 'Valor corrigido / previsto', 'Status', 'Valor efetivo', 'Fator']
cols_p_aux = ['linha imóvel', 'n venc', 'defasagem', 'n base', 'n chaves', 'chave obra', 'chave pós', 'juros', 'n fim',
              'L obra base', 'L obra venc', 'L pós chaves', 'L pós venc', 'n alvo fim', 'L obra fim', 'L pós fim', 'fator venc',
              'fator fim', 'valor até o fim', 'estimada', 'data venc (dia)', 'pago', 'n fluxo', 'data fluxo', 'chave alerta',
              'fluxo TIR', 't anos', 'fator CDI', 'CDI bruto', 'CDI líquido',
              'amortização', 'id no app']   # AR e AS: preenchidas pelo app (src/main/planilha.gs)
cabecalho(wp, 1, cols_p + cols_p_aux, [32, 17, 13, 18, 14, 13, 18, 32, 32, 19, 24, 18, 10] + [11] * len(cols_p_aux), 48)
fmt_p = [None, None, MES, BRL, None, DATA, BRL, None, None]
ANL = 'Análise!'
for r in range(2, 2 + N_PARCELAS):
    for col, fmt in enumerate(fmt_p, start=1):
        estilo(wp.cell(row=r, column=col), fmt, fill_entrada)
    imv = lambda letra: f'INDEX(Imóveis!${letra}$2:${letra}${1 + N_IMOVEIS},N{r})'
    g = lambda expr, vazio='""': f'=IF($N{r}="",{vazio},{expr})'
    f = {
        'N': f'=IF(OR(A{r}="",C{r}=""),"",IFERROR(MATCH(A{r},Imóveis!$A$2:$A${1 + N_IMOVEIS},0),""))',
        'O': g(n_de(f'C{r}')),
        'P': g(f'N({imv("H")})'),
        'Q': g(imv('Y')),
        'R': g(imv('Z')),
        'S': g(imv('W')),
        'T': g(imv('X')),
        'U': g(f'N({imv("K")})'),
        'V': g(imv('AB')),
        'W': g(L(f'S{r}', f'Q{r}')),
        'X': g(L(f'S{r}', f'MIN(O{r},R{r})-P{r}')),
        'Y': g(L(f'T{r}', f'R{r}-P{r}')),
        'Z': g(L(f'T{r}', f'O{r}-P{r}')),
        'AA': g(f'MIN(O{r},V{r})'),
        'AB': g(L(f'S{r}', f'MIN(AA{r},R{r})-P{r}')),
        'AC': g(L(f'T{r}', f'AA{r}-P{r}')),
        'AD': g(f'IF(OR(E{r}="Não",Q{r}=""),1,X{r}/W{r}*IF(O{r}>R{r},Z{r}/Y{r}*(1+U{r})^(O{r}-R{r}),1))'),
        'AE': g(f'IF(OR(E{r}="Não",Q{r}=""),1,AB{r}/W{r}*IF(AA{r}>R{r},AC{r}/Y{r}*(1+U{r})^(AA{r}-R{r}),1))'),
        'AF': g(f'IF(AR{r}<>"",AR{r},N(D{r})*AE{r})', '0'),
        'AG': g(f'IF(O{r}<=R{r},O{r}-P{r}>{imv("AD")},O{r}-P{r}>{imv("AE")})', 'FALSE'),
        'AH': g(f'DATE(YEAR(C{r}),MONTH(C{r}),MIN(IF(N({imv("L")})=0,10,{imv("L")}),DAY(EOMONTH(C{r},0))))'),
        'AI': g(f'OR(F{r}<>"",G{r}<>"")', 'FALSE'),
        'AJ': g(f'IF(F{r}<>"",{n_de(f"F{r}")},O{r})'),
        'AK': g(f'IF(F{r}<>"",F{r},AH{r})'),
        'AL': g(f'IF(AND(NOT(AI{r}),K{r}<>"Transferida",AH{r}<=Configurações!$B$3+Configurações!$B$21),AH{r}+ROW()/100000,"")'),
        'AM': g(f'IF(AND(A{r}={ANL}$B$3,K{r}="Pago"),-L{r},0)', '0'),
        'AN': g(f'IF(AM{r}=0,0,(AK{r}-{ANL}$F$4)/365)', '0'),
        'AO': g(f'IF(AM{r}=0,0,{L(chr(34) + "CDI" + chr(34), ANL + "$F$5")}/{L(chr(34) + "CDI" + chr(34), f"AJ{r}")})', '0'),
        'AP': g(f'-AM{r}*AO{r}', '0'),
        'AQ': g(f'IF(AM{r}=0,0,-AM{r}+(AP{r}+AM{r})*(1-IF({ANL}$F$6-AK{r}<=180,0.225,IF({ANL}$F$6-AK{r}<=360,0.2,IF({ANL}$F$6-AK{r}<=720,0.175,0.15)))))', '0'),
        # visíveis
        'J': f'=IF(A{r}="","",IF($N{r}="","",N(D{r})*AD{r}))',
        'K': (f'=IF(A{r}="","",IF($N{r}="","Imóvel não cadastrado",IF(AI{r},"Pago",IF(OR(O{r}>{imv("AA")},AND(N({imv("O")})>0,N({imv("O")})<=Configurações!$B$3)),"Transferida",'
              f'IF(AH{r}<Configurações!$B$3,"Em aberto",IF(AG{r},"Estimada","Prevista"))))))'),
        'L': f'=IF(OR(A{r}="",$N{r}=""),"",IF(AI{r},IF(G{r}<>"",G{r},J{r}),J{r}))',
        'M': f'=IF(OR(A{r}="",$N{r}=""),"",AD{r})',
    }
    fmts = {'J': BRL, 'L': BRL, 'M': '0.0000', 'AF': BRL, 'AH': DATA, 'AK': DATA}
    for letra, formula in f.items():
        c = wp[f'{letra}{r}']
        c.value = formula
        estilo(c, fmts.get(letra), fill_calc)
validar(wp, f'A2:A{1 + N_PARCELAS}', V_IMOVEIS)
validar(wp, f'B2:B{1 + N_PARCELAS}', V_TIPOS)
validar(wp, f'E2:E{1 + N_PARCELAS}', V_SIMNAO)
for col in range(14, 14 + len(cols_p_aux)):
    wp.column_dimensions[get_column_letter(col)].hidden = True
for faixa in ('A2:A', 'H2:H'):
    quebrar(wp, f'{faixa}{1 + N_PARCELAS}')
wp.freeze_panes = 'D2'
faixa_status = f'K2:K{1 + N_PARCELAS}'
for texto, cor, fundo in [('Pago', '006C10', 'E6F4E8'), ('Em aberto', 'C62F30', 'FDE9E9'), ('Estimada', '1D4F86', 'EAF2FB'),
                          ('Transferida', '858C96', 'EEF1F5'), ('Imóvel não cadastrado', 'C62F30', 'FDE9E9')]:
    wp.conditional_formatting.add(faixa_status, CellIsRule(operator='equal', formula=[f'"{texto}"'],
                                                          font=Font(color=cor, bold=True), fill=PatternFill('solid', fgColor=fundo)))

# exemplo de parcelas (como no app): sinal, 36 mensais, 3 balões anuais e chaves
def mes_mais(d, k):
    t = d.year * 12 + d.month - 1 + k
    return dt.date(t // 12, t % 12 + 1, 1)


exemplo = [('Entrada / sinal', dt.date(2025, 10, 1), 65000, 'Não', 'Sinal')]
exemplo += [('Mensal', mes_mais(dt.date(2025, 11, 1), i), 3500, 'Sim', f'Mensal {i + 1}/36') for i in range(36)]
exemplo += [('Balão', mes_mais(dt.date(2026, 4, 1), 12 * i), 30000, 'Sim', f'Balão anual {i + 1}/3') for i in range(3)]
exemplo += [('Chaves', dt.date(2028, 10, 1), 369000, 'Sim', 'Chaves (financiar ou quitar)')]
exemplo.sort(key=lambda x: x[1])
for i, (tipo, venc, valor, corrige, desc) in enumerate(exemplo):
    r = 2 + i
    wp[f'A{r}'] = ex['A']
    wp[f'B{r}'] = tipo
    wp[f'C{r}'] = venc
    wp[f'D{r}'] = valor
    wp[f'E{r}'] = corrige
    wp[f'H{r}'] = desc
    pago_ate = mes_mais(dt.date(hoje.year, hoje.month, 1), -1)
    if venc <= pago_ate or tipo == 'Entrada / sinal':
        wp[f'F{r}'] = dt.date(venc.year, venc.month, 10) if tipo != 'Entrada / sinal' else dt.date(2025, 10, 15)

# ================= Custos =================
wcu = wb.create_sheet('Custos', 3)
cabecalho(wcu, 1, ['Imóvel', 'Data', 'Categoria', 'Descrição', 'Valor (R$)', 'Abate no IR?', 'fluxo TIR', 't anos', 'fator CDI', 'CDI bruto', 'CDI líquido'],
          [32, 13, 30, 40, 18, 14, 10, 10, 10, 10, 10])
for r in range(2, 2 + N_CUSTOS):
    for col, fmt in enumerate([None, DATA, None, None, BRL, None], start=1):
        estilo(wcu.cell(row=r, column=col), fmt, fill_entrada)
    ok = f'AND(A{r}={ANL}$B$3,A{r}<>"",B{r}<>"")'
    f = {
        'G': f'=IF({ok},-N(E{r}),0)',
        'H': f'=IF(G{r}=0,0,(B{r}-{ANL}$F$4)/365)',
        'I': f'=IF(G{r}=0,0,{L(chr(34) + "CDI" + chr(34), ANL + "$F$5")}/{L(chr(34) + "CDI" + chr(34), n_de(f"B{r}"))})',
        'J': f'=-G{r}*I{r}',
        'K': f'=IF(G{r}=0,0,-G{r}+(J{r}+G{r})*(1-IF({ANL}$F$6-B{r}<=180,0.225,IF({ANL}$F$6-B{r}<=360,0.2,IF({ANL}$F$6-B{r}<=720,0.175,0.15)))))',
    }
    for letra, formula in f.items():
        wcu[f'{letra}{r}'] = formula
        estilo(wcu[f'{letra}{r}'], None, fill_calc)
for letra in 'GHIJK':
    wcu.column_dimensions[letra].hidden = True
validar(wcu, f'A2:A{1 + N_CUSTOS}', V_IMOVEIS)
validar(wcu, f'C2:C{1 + N_CUSTOS}', V_CATEG)
validar(wcu, f'F2:F{1 + N_CUSTOS}', V_SIMNAO)
wcu.freeze_panes = 'B2'
wcu['A2'], wcu['B2'], wcu['C2'], wcu['E2'], wcu['F2'] = ex['A'], dt.date(2025, 10, 20), 'Taxa de assessoria / SATI', 2500, 'Não'
wcu['M1'] = 'Abate no IR: marque "Sim" para ITBI, escritura, registro, corretagem da compra e reforma (com comprovante).'
wcu['M1'].font = f_sub
wcu.column_dimensions['L'].width = 3
wcu.column_dimensions['M'].width = 70
quebrar(wcu, 'M1:M1')
for faixa in ('A2:A', 'D2:D'):
    quebrar(wcu, f'{faixa}{1 + N_CUSTOS}')

# ================= Remessas em euro =================
N_REMESSAS = 300
wre = wb.create_sheet('Remessas')
cabecalho(wre, 1, ['Data', 'Euros enviados (€)', 'Reais recebidos (R$)', 'Imóvel', 'Observação', 'Sua cotação (R$ por €)', 'Cotação do mês (Banco Central)', 'Diferença'],
          [13, 20, 20, 32, 32, 18, 20, 13])
EUR, COT = '[$€-2] #,##0.00', '"R$" 0.0000'
for r in range(2, 2 + N_REMESSAS):
    for col, fmt in enumerate([DATA, EUR, BRL, None, None], start=1):
        estilo(wre.cell(row=r, column=col), fmt, fill_entrada)
    busca = f"INDEX('Índices'!$A$4:$AZ$700,YEAR(A{r})*12+MONTH(A{r})-{N0},MATCH(\"EUR\",'Índices'!$A$1:$AZ$1,0))"
    for letra, formula, fmt in [
        ('F', f'=IF(OR(N(B{r})=0,N(C{r})=0),"",C{r}/B{r})', COT),
        ('G', f'=IF(A{r}="","",IFERROR(IF(N({busca})>0,{busca}/10000,""),""))', COT),
        ('H', f'=IF(OR(F{r}="",G{r}=""),"",F{r}/G{r}-1)', PCT),
    ]:
        wre[f'{letra}{r}'] = formula
        estilo(wre[f'{letra}{r}'], fmt, fill_calc)
validar(wre, f'D2:D{1 + N_REMESSAS}', V_IMOVEIS)
for faixa in ('D2:D', 'E2:E'):
    quebrar(wre, f'{faixa}{1 + N_REMESSAS}')
for r, (rotulo, formula, fmt) in enumerate([
    ('Total enviado (€)', f'=SUM(B2:B{1 + N_REMESSAS})', EUR), ('Total recebido (R$)', f'=SUM(C2:C{1 + N_REMESSAS})', BRL),
    ('Sua cotação média', '=IF(K1>0,K2/K1,"")', COT)], start=1):
    wre[f'J{r}'], wre[f'K{r}'] = rotulo, formula
    estilo(wre[f'J{r}'], None, fill_kpi, f_negrito)
    estilo(wre[f'K{r}'], fmt, fill_kpi, f_negrito)
wre['J5'] = 'Use os euros que saíram da sua conta (com a taxa) e os reais que chegaram no Brasil: a cotação já mostra o custo real do envio.'
wre['J5'].font = f_sub
wre.column_dimensions['I'].width = 3
wre.column_dimensions['J'].width = 40
wre.column_dimensions['K'].width = 20
quebrar(wre, 'J5:J5')
wre.freeze_panes = 'B2'

# ================= Análise e IR =================
wa = wb.create_sheet('Análise', 4)
wa.title = 'Análise'
wa.sheet_view.showGridLines = False
wa.column_dimensions['A'].width = 60
wa.column_dimensions['B'].width = 44
wa.column_dimensions['C'].width = 4
wa.column_dimensions['D'].width = 4
wa['A1'] = 'Análise do investimento e IR na venda'
wa['A1'].font = f_titulo
entradas_a = [
    (3, 'Imóvel', ex['A'], None),
    (4, 'Simular venda por (R$) — vazio usa a avaliação', None, BRL),
    (5, 'Corretagem na simulação (%) — vazio usa o padrão', None, PCT),
    (6, 'Isenção do IR na simulação', 'Nenhuma', None),
    (7, 'Valor reinvestido (180 dias) — vazio = tudo', None, BRL),
]
for linha, rot, val, fmt in entradas_a:
    wa.cell(row=linha, column=1, value=rot).font = f_normal
    c = wa.cell(row=linha, column=2, value=val)
    estilo(c, fmt, fill_entrada)
validar(wa, 'B3', V_IMOVEIS)
validar(wa, 'B6', V_ISENCAO)
im = lambda letra: f'INDEX(Imóveis!${letra}$2:${letra}${1 + N_IMOVEIS},$F$3)'
P = lambda col: f'Parcelas!${col}$2:${col}${1 + N_PARCELAS}'
C = lambda col: f'Custos!${col}$2:${col}${1 + N_CUSTOS}'
# bloco auxiliar (E:F)
aux = [
    (3, 'linha do imóvel', f'=IFERROR(MATCH(B3,Imóveis!$A$2:$A${1 + N_IMOVEIS},0),1)', '0'),
    (4, 'data do 1º pagamento', f'=MIN(IF(F8=0,99999,F8),IF(F9=0,99999,F9))', DATA),
    (5, 'mês final (n)', f'={im("AB")}', '0'),
    (6, 'data final', f'=IF(F7,{im("O")},Configurações!$B$3)', DATA),
    (7, 'vendido?', f'={im("O")}<>""', None),
    (8, '1º pagamento de parcela', f'=_xlfn.MINIFS({P("AK")},{P("A")},B3,{P("K")},"Pago")', DATA),
    (9, '1º custo extra', f'=_xlfn.MINIFS({C("B")},{C("A")},B3)', DATA),
]
for linha, rot, formula, fmt in aux:
    wa.cell(row=linha, column=5, value=rot).font = f_sub
    c = wa.cell(row=linha, column=6, value=formula)
    estilo(c, fmt, fill_calc)
wa.column_dimensions['E'].width = 22
wa.column_dimensions['F'].width = 14

res = [
    (10, 'Resultado', None, None, True),
    (11, 'Situação', '=IF(F7,"Vendido em "&TEXT(F6,"dd/mm/yyyy")&" (resultado real)","Simulação: se vendesse hoje")', None, False),
    (12, 'Valor de venda / mercado', f'=IF(F7,N({im("P")}),IF(B4<>"",B4,IF(N({im("M")})>0,{im("M")},N({im("AF")}))))', BRL, False),
    (13, '(−) Corretagem', f'=IF(F7,N({im("Q")}),B12*IF(B5="",Configurações!$B$20,B5))', BRL, False),
    (14, '(−) Outros custos da venda', f'=IF(F7,N({im("R")}),0)', BRL, False),
    (15, '(−) Saldo devedor quitado / transferido', f'=IF(AND(F7,{im("S")}<>""),N({im("S")}),SUMIFS({P("AF")},{P("A")},B3,{P("K")},"<>Pago"))', BRL, False),
    (16, '(−) IR sobre o ganho', f'=IF(AND(F7,{im("T")}<>""),N({im("T")}),B33)', BRL, False),
    (17, 'Recebido líquido', '=B12-B13-B14-B15-B16', BRL, True),
    (18, 'Parcelas pagas', f'=SUMIFS({P("L")},{P("A")},B3,{P("K")},"Pago")', BRL, False),
    (19, 'Custos extras', f'=SUMIFS({C("E")},{C("A")},B3)', BRL, False),
    (20, 'Total investido', '=B18+B19', BRL, True),
    (21, 'Lucro', '=B17-B20', BRL, True),
    (22, 'Retorno sobre o investido', '=IF(B20=0,"",B21/B20)', PCT, False),
    (23, 'Rentabilidade (TIR, ao ano)', '=IF(OR(B18=0,SIGN(J3)=SIGN(J4)),"",K52)', PCT, True),
    (24, 'Mesmo dinheiro no CDI (bruto)', f'=SUM({P("AP")})+SUM({C("J")})', BRL, False),
    (25, 'Mesmo dinheiro no CDI (líquido de IR)', f'=SUM({P("AQ")})+SUM({C("K")})', BRL, False),
    (26, 'Imóvel − CDI líquido', '=B17-B25', BRL, True),
    (28, 'Imposto de Renda (estimativa)', None, None, True),
    (29, 'Custo de aquisição (pago + saldo + custos que abatem)', f'=B18+B15+SUMIFS({C("E")},{C("A")},B3,{C("F")},"Sim",{C("B")},"<="&F6)', BRL, False),
    (30, 'Ganho de capital', '=MAX(0,B12-B13-B29)', BRL, False),
    (31, 'Fator de redução FR2 (1,0035 por mês desde a compra)', f'=1.0035^-MAX(0,F5-MAX(N({im("AC")}),2005*12+11))', '0.0000', False),
    (32, 'Base de cálculo (após redução e isenção)', ('=B30*B31*(1-IF(B34="Único imóvel até R$ 440 mil",IF(B12<=440000,1,0),'
                                                     'IF(B34="Comprar outro em 180 dias",MIN(1,MAX(0,IF(B35="",1,B35/MAX(1,B12-B13)))),0)))'), BRL, False),
    (33, 'IR estimado (15% a 22,5% por faixas)', ('=0.15*MIN(B32,5000000)+0.175*MAX(0,MIN(B32,10000000)-5000000)'
                                                  '+0.2*MAX(0,MIN(B32,30000000)-10000000)+0.225*MAX(0,B32-30000000)'), BRL, True),
    (34, 'Isenção considerada', f'=IF(F7,IF({im("U")}="","Nenhuma",{im("U")}),B6)', None, False),
    (35, 'Valor reinvestido considerado', f'=IF(F7,{im("V")},B7)', BRL, False),
    (36, 'Prazo do DARF (último dia útil do mês seguinte)', '=IF(B33>0,WORKDAY(EOMONTH(F6,1)+1,-1),"")', DATA, False),
    (37, 'Prazo para reinvestir (180 dias)', '=F6+180', DATA, False),
]
for linha, rot, formula, fmt, negrito in res:
    a = wa.cell(row=linha, column=1, value=rot)
    a.font = f_negrito if negrito else f_normal
    if formula is None:
        a.font = Font(name=FONTE, size=12, bold=True, color=AZUL)
        continue
    c = wa.cell(row=linha, column=2, value=formula)
    estilo(c, fmt, fill_calc, f_negrito if negrito else f_normal)
wa['A39'] = 'O IR é estimativa para pessoa física residente; confirme com um contador. Venda antes das chaves (repasse): confirme se a isenção dos 180 dias se aplica.'
wa['A39'].font = f_sub
wa.merge_cells('A39:B39')
quebrar(wa, 'A39:A39')
wa.row_dimensions[39].height = 34
quebrar(wa, 'B3:B3')
# TIR por bisseção (H:K) — funciona com datas irregulares e ignora linhas vazias
wa['H1'] = 'cálculo da TIR (não editar)'
wa['H1'].font = f_sub
npv = lambda taxa: (f'SUMPRODUCT({P("AM")}/(1+{taxa})^{P("AN")})+SUMPRODUCT({C("G")}/(1+{taxa})^{C("H")})'
                    f'+$B$17/(1+{taxa})^(($F$6-$F$4)/365)')
wa['I3'], wa['J3'] = 'VPL a -90%', '=' + npv('-0.9')
wa['I4'], wa['J4'] = 'VPL a 500%', '=' + npv('5')
for k in range(46):
    r = 6 + k
    if k == 0:
        wa[f'H{r}'], wa[f'I{r}'] = -0.9, 5
    else:
        wa[f'H{r}'] = f'=IF(K{r - 1}>0,J{r - 1},H{r - 1})' if False else f'=IF(L{r - 1}>0,J{r - 1},H{r - 1})'
        wa[f'I{r}'] = f'=IF(L{r - 1}>0,I{r - 1},J{r - 1})'
    wa[f'J{r}'] = f'=(H{r}+I{r})/2'
    wa[f'L{r}'] = '=' + npv(f'J{r}')
wa['K52'] = '=J51'
for col in 'EFHIJKL':
    wa.column_dimensions[col].hidden = True

# ================= Comparação =================
wco = wb.create_sheet('Comparação')
wco.sheet_view.showGridLines = False
wco['A1'] = 'E se o mesmo dinheiro estivesse em…'
wco['A1'].font = f_titulo
wco['A2'] = '="Imóvel: "&Análise!B3&" (troque na aba Análise)"'
wco['A2'].font = f_sub
N_COMP = 240                       # 20 anos de meses
C0, CF = 14, 14 + N_COMP - 1
cabecalho(wco, 4, ['Onde', 'Teria (R$)', 'Resultado (R$)', 'Sobre o investido', 'Diferença para o imóvel (R$)', 'Observação'], [30, 20, 20, 20, 28, 46])
fim_col = lambda col: f'IFERROR(INDEX({col}{C0}:{col}{CF},Análise!$F$5-$H${C0}+1),"")'
for i, (nome, formula, obs) in enumerate([
    ('Este imóvel', '=Análise!B17', 'Depois de corretagem, saldo devedor e IR'),
    ('CDI', '=Análise!B25', 'Líquido de IR'),
    ('Euro', '=' + fim_col('F'), 'Sem descontar IR nem taxas'),
    ('Bitcoin', '=' + fim_col('G'), 'Sem descontar IR nem taxas'),
]):
    r = 5 + i
    vals = [nome, formula, f'=IF(B{r}="","sem cotação",B{r}-Análise!$B$20)', f'=IF(OR(B{r}="",Análise!$B$20=0),"",B{r}/Análise!$B$20-1)',
            f'=IF(B{r}="","",B{r}-$B$5)' if i else None, obs]
    for col, (v, fmt) in enumerate(zip(vals, [None, BRL, BRL, PCT, BRL, None]), start=1):
        wco.cell(row=r, column=col, value=v)
        estilo(wco.cell(row=r, column=col), fmt, fill_calc, f_negrito if col == 1 else f_normal)
wco['A10'] = 'Cada pagamento "compra" a moeda pela cotação média do mês em que foi feito; o total é avaliado pela última cotação. Mostra o que já aconteceu, não o que vai acontecer.'
wco['A10'].font = f_sub
wco.merge_cells('A10:F10')
quebrar(wco, 'A10:A10')
wco.row_dimensions[10].height = 30
wco['A12'] = 'Mês a mês'
wco['A12'].font = Font(name=FONTE, size=12, bold=True, color=AZUL)
for i, t in enumerate(['Mês', 'Pago no mês', 'Euro (R$)', 'Bitcoin (R$)', 'Total pago', 'Valeria em euro', 'Valeria em bitcoin', 'n', 'unid. euro', 'unid. bitcoin'], start=1):
    c = wco.cell(row=13, column=i, value=t)
    c.font, c.fill, c.border = f_cab, fill_cab, borda
wco.column_dimensions['G'].width = 20
for r in range(C0, CF + 1):
    ant = r - 1
    def preco(chave, col):          # mês sem cotação ainda: repete a anterior
        busca = f"INDEX('Índices'!$A$4:$AZ$700,$H{r}-{N0 - 1},MATCH(\"{chave}\",'Índices'!$A$1:$AZ$1,0))"
        antes = '""' if r == C0 else f'{col}{ant}'
        return f'=IF($H{r}="","",IFERROR(IF(N({busca})>0,{busca}/10000,{antes}),{antes}))'
    f = {
        'H': f'=IF(OR(Análise!$F$4>=99999,Análise!$F$4=0),"",{n_de("Análise!$F$4")})' if r == C0 else f'=IF(H{ant}="","",IF(H{ant}>=Análise!$F$5,"",H{ant}+1))',
        'A': f'=IF(H{r}="","",DATE(INT(H{r}/12),MOD(H{r},12)+1,1))',
        'B': f'=IF(H{r}="","",-SUMIFS({P("AM")},{P("AJ")},H{r})+SUMIFS({C("E")},{C("A")},Análise!$B$3,{C("B")},">="&A{r},{C("B")},"<"&EDATE(A{r},1)))',
        'C': preco('EUR', 'C'), 'D': preco('BTC', 'D'),
        'E': f'=IF(H{r}="","",B{r}+' + ('0' if r == C0 else f'N(E{ant})') + ')',
        # sem cotação no primeiro mês não há como comparar: fica vazio até o fim
        'I': f'=IF(OR(H{r}="",C{r}="",C${C0}=""),"",B{r}/C{r}+' + ('0' if r == C0 else f'N(I{ant})') + ')',
        'J': f'=IF(OR(H{r}="",D{r}="",D${C0}=""),"",B{r}/D{r}+' + ('0' if r == C0 else f'N(J{ant})') + ')',
        'F': f'=IF(I{r}="","",I{r}*C{r})', 'G': f'=IF(J{r}="","",J{r}*D{r})',
    }
    for col, formula in f.items():
        wco[f'{col}{r}'] = formula
        estilo(wco[f'{col}{r}'], MES if col == 'A' else ('0' if col == 'H' else ('0.00000000' if col in 'IJ' else BRL)), fill_calc)
for col in 'HIJ':
    wco.column_dimensions[col].hidden = True

# ================= Previsão =================
wpv = wb.create_sheet('Previsão', 3)
wpv.sheet_view.showGridLines = False
wpv['A1'] = 'Previsão de pagamentos (próximos 36 meses)'
wpv['A1'].font = f_titulo
wpv['A3'] = 'Imóvel'
estilo(wpv['B3'], None, fill_entrada)
wpv['B3'] = 'Todos'
wpv.merge_cells('B3:D3')
estilo(wpv['C3'], None, fill_entrada)
estilo(wpv['D3'], None, fill_entrada)
validar(wpv, 'B3', V_IMOVEIS_TODOS)
cabecalho(wpv, 5, ['Mês'] + TIPOS + ['Total do mês', 'Acumulado', 'Índice', 'n'], [12, 17, 17, 17, 17, 17, 17, 18, 18, 13, 8])
for k in range(36):
    r = 6 + k
    wpv[f'A{r}'] = f'=DATE(YEAR(Configurações!$B$3),MONTH(Configurações!$B$3)+{k},1)'
    wpv[f'K{r}'] = f'={n_de(f"A{r}")}'
    estilo(wpv[f'A{r}'], 'mmm/yy', fill_calc)
    for j, tipo in enumerate(TIPOS):
        col = get_column_letter(2 + j)
        wpv[f'{col}{r}'] = (f'=SUMIFS({P("L")},{P("AJ")},$K{r},{P("B")},"{tipo}",{P("K")},"<>Transferida",'
                            f'{P("A")},IF($B$3="Todos","*",$B$3))')
        estilo(wpv[f'{col}{r}'], BRL_OCULTA_ZERO, fill_calc)
    wpv[f'H{r}'] = f'=SUM(B{r}:G{r})'
    wpv[f'I{r}'] = f'=H{r}' if k == 0 else f'=I{r - 1}+H{r}'
    wpv[f'J{r}'] = (f'=IF(H{r}=0,"",IF(COUNTIFS({P("AJ")},$K{r},{P("K")},"Estimada",{P("A")},IF($B$3="Todos","*",$B$3))>0,"Estimado","Publicado"))')
    for col in 'HIJ':
        estilo(wpv[f'{col}{r}'], {'H': BRL_OCULTA_ZERO, 'I': BRL, 'J': None}[col], fill_calc, f_negrito if col == 'H' else f_normal)
wpv.column_dimensions['K'].hidden = True
graf = BarChart()
graf.type, graf.grouping, graf.overlap = 'col', 'stacked', 100
graf.title = 'Pagamentos previstos por mês'
graf.y_axis.title = 'R$'
graf.add_data(Reference(wpv, min_col=2, max_col=7, min_row=5, max_row=41), titles_from_data=True)
graf.set_categories(Reference(wpv, min_col=1, min_row=6, max_row=41))
for s, cor in zip(graf.series, ['257DE0', 'F47230', '00B894', 'F2A600', 'EE7FAC', '008A17']):
    s.graphicalProperties.solidFill = cor
    s.graphicalProperties.line.solidFill = cor
graf.height, graf.width = 9, 26
graf.roundedCorners = False
graf.legend.position = 'b'
graf.legend.overlay = False
graf.title.overlay = False
graf.x_axis.delete = False
graf.y_axis.delete = False
graf.y_axis.numFmt = '#,##0'
wpv.add_chart(graf, 'M3')

# ================= Financiamento =================
wf = wb.create_sheet('Financiamento', 5)
wf.sheet_view.showGridLines = False
wf['A1'] = 'Simulador de financiamento nas chaves: SAC × Price'
wf['A1'].font = f_titulo
ent_f = [
    (3, 'Valor a financiar (R$)', 300000, BRL),
    (4, 'Juros (% ao ano, efetiva)', 0.1069, PCT),
    (5, 'Prazo (meses, até 420)', 360, '0'),
    (6, 'TR (% ao mês) — vazio usa a média dos últimos 12 meses', None, PCT_AM),
    (7, 'Seguro MIP (% ao mês do saldo)', 0.00025, PCT_AM),
    (8, 'Seguro DFI (% ao mês do valor do imóvel)', 0.000066, '0.0000%'),
    (9, 'Valor do imóvel (R$)', 650000, BRL),
    (10, 'Tarifa mensal (R$)', 25, BRL),
    (11, 'Amortização extra por mês (R$)', 0, BRL),
    (12, 'Renda familiar bruta (R$, opcional)', None, BRL),
]
for linha, rot, val, fmt in ent_f:
    wf.cell(row=linha, column=1, value=rot).font = f_normal
    estilo(wf.cell(row=linha, column=2, value=val), fmt, fill_entrada)
wf['A13'] = 'TR usada'
wf['B13'] = f"=IF(B6=\"\",INDEX('Níveis'!$B$5:${COL_FIM_NIVEIS}$5,MATCH(\"TR\",{NIV_CHAVES},0)),B6)"
wf['A14'] = 'Juros ao mês'
wf['B14'] = '=(1+B4)^(1/12)-1'
wf['A15'] = 'Prestação Price inicial (sem TR e seguros)'
wf['B15'] = '=IF(B14=0,B3/B5,B3*B14/(1-(1+B14)^-B5))'
for r, fmt in ((13, PCT_AM), (14, PCT_AM), (15, BRL)):
    wf.cell(row=r, column=1).font = f_normal
    estilo(wf.cell(row=r, column=2), fmt, fill_calc)
wf['A16'] = 'Juros sugeridos: média do crédito imobiliário em out/2026 (Banco Central, série 20774). Seguros e tarifa: referências, troque pelos da proposta.'
wf['A16'].font = f_sub
wf.column_dimensions['A'].width = 56
wf.column_dimensions['B'].width = 19
wf.column_dimensions['C'].width = 16
# comparação
wf['D3'], wf['E3'], wf['F3'] = 'Comparação', 'SAC', 'Price'
for c in (wf['D3'], wf['E3'], wf['F3']):
    c.font, c.fill = f_cab, fill_cab
LIN0, LINF = 20, 20 + 420 - 1
comp = [
    (4, 'Primeira parcela', f'=G{LIN0}', f'=Q{LIN0}', BRL),
    (5, 'Última parcela', f'=IF(E6=0,0,INDEX(G{LIN0}:G{LINF},E6))', f'=IF(F6=0,0,INDEX(Q{LIN0}:Q{LINF},F6))', BRL),
    (6, 'Prazo efetivo (meses)', f'=COUNTIF(G{LIN0}:G{LINF},">0")', f'=COUNTIF(Q{LIN0}:Q{LINF},">0")', '0'),
    (7, 'Total de juros', f'=SUM(C{LIN0}:C{LINF})', f'=SUM(M{LIN0}:M{LINF})', BRL),
    (8, 'Seguros e tarifas', f'=SUM(E{LIN0}:E{LINF})', f'=SUM(O{LIN0}:O{LINF})', BRL),
    (9, 'Total pago', f'=SUM(H{LIN0}:H{LINF})', f'=SUM(R{LIN0}:R{LINF})', BRL),
    (10, 'Custo efetivo total (CET, ao ano)', f'=(1+IRR(J{LIN0 - 1}:J{LINF},0.01))^12-1', f'=(1+IRR(T{LIN0 - 1}:T{LINF},0.01))^12-1', PCT),
    (11, 'Renda para a 1ª parcela ser 30%', '=E4/0.3', '=F4/0.3', BRL),
    (12, '1ª parcela / renda informada', '=IF(N($B$12)=0,"",E4/$B$12)', '=IF(N($B$12)=0,"",F4/$B$12)', PCT),
]
for linha, rot, fs, fp, fmt in comp:
    wf.cell(row=linha, column=4, value=rot).font = f_normal
    estilo(wf.cell(row=linha, column=5, value=fs), fmt, fill_calc)
    estilo(wf.cell(row=linha, column=6, value=fp), fmt, fill_calc)
wf.column_dimensions['D'].width = 34
wf.column_dimensions['E'].width = 19
wf.column_dimensions['F'].width = 19
# tabelas mês a mês
cab_t = ['Mês', 'Saldo corrigido', 'Juros', 'Amortização', 'Seguros + tarifa', 'Extra', 'Parcela', 'Desembolso', 'Saldo final', 'Fluxo CET']
for i, t in enumerate(cab_t):
    for base, nome in ((1, 'SAC'), (11, 'Price')):
        c = wf.cell(row=LIN0 - 2, column=base + i, value=f'{t} ({nome})' if i == 0 else t)
        c.font, c.fill = f_cab, fill_cab
        c.alignment = Alignment(wrap_text=True, vertical='center', horizontal=('center' if base == 11 else 'left') if i == 0 else 'right')
wf.row_dimensions[LIN0 - 2].height = 30
wf['J19'] = '=-B3'
wf['T19'] = '=-B3'
wf.row_dimensions[19].hidden = True   # só o fluxo inicial do CET
for k in range(420):
    r = LIN0 + k
    for base, price in ((0, False), (10, True)):
        col = lambda i: get_column_letter(base + i)
        A, B, Cc, D, E, F, G, H, I, J = (col(i) for i in range(1, 11))
        ant = '$B$3' if k == 0 else f'{I}{r - 1}'
        wf[f'{A}{r}'] = k + 1
        wf[f'{A}{r}'].font = f_normal
        wf[f'{A}{r}'].alignment = Alignment(horizontal='center' if price else 'left')
        wf[f'{B}{r}'] = f'=IF(OR({A}{r}>$B$5,{ant}<=0.005),0,{ant}*(1+$B$13))'
        wf[f'{Cc}{r}'] = f'={B}{r}*$B$14'
        amort = f'$B$15*(1+$B$13)^{A}{r}-{Cc}{r}' if price else f'$B$3/$B$5*(1+$B$13)^{A}{r}'
        wf[f'{D}{r}'] = f'=IF({B}{r}=0,0,IF({A}{r}=$B$5,{B}{r},MIN({B}{r},{amort})))'
        wf[f'{E}{r}'] = f'=IF({B}{r}=0,0,{B}{r}*$B$7+$B$9*$B$8+$B$10)'
        wf[f'{F}{r}'] = f'=IF({B}{r}=0,0,MIN({B}{r}-{D}{r},$B$11))'
        wf[f'{G}{r}'] = f'=IF({B}{r}=0,0,{Cc}{r}+{D}{r}+{E}{r})'
        wf[f'{H}{r}'] = f'={G}{r}+{F}{r}'
        wf[f'{I}{r}'] = f'=IF({B}{r}=0,0,MAX(0,{B}{r}-{D}{r}-{F}{r}))'
        wf[f'{J}{r}'] = f'={H}{r}'
        for x in (B, Cc, D, E, F, G, H, I, J):
            wf[f'{x}{r}'].number_format = BRL_OCULTA_ZERO
            wf[f'{x}{r}'].font = f_normal
for letra in 'GHIJKLMNOPQRST':
    wf.column_dimensions[letra].width = max(wf.column_dimensions[letra].width or 0, 17)
wf.column_dimensions['J'].hidden = True
wf.column_dimensions['T'].hidden = True
gf = LineChart()
gf.title = 'Valor da parcela: SAC × Price'
gf.y_axis.title = 'R$'
gf.add_data(Reference(wf, min_col=7, min_row=LIN0 - 2, max_row=LIN0 + 359), titles_from_data=True)
gf.add_data(Reference(wf, min_col=17, min_row=LIN0 - 2, max_row=LIN0 + 359), titles_from_data=True)
from openpyxl.chart.series import SeriesLabel
gf.series[0].tx = SeriesLabel(v='SAC')
gf.series[1].tx = SeriesLabel(v='Price')
for s, cor in zip(gf.series, ['257DE0', 'F47230']):
    s.graphicalProperties.line.solidFill = cor
    s.graphicalProperties.line.width = 22000
    s.smooth = False
gf.height, gf.width = 8, 18
gf.roundedCorners = False
gf.legend.position = 'b'
gf.legend.overlay = False
gf.title.overlay = False
gf.x_axis.delete = False
gf.y_axis.delete = False
gf.y_axis.numFmt = '#,##0'
wf.add_chart(gf, 'H2')

# ================= Painel =================
wpa = wb.create_sheet('Painel', 0)
wpa.sheet_view.showGridLines = False
wpa['A1'] = 'Do Contrato à Chave — Painel'
wpa['A1'].font = f_titulo
wpa['A2'] = '="Atualizado em "&TEXT(Configurações!$B$3,"dd/mm/yyyy")'
wpa['A2'].font = f_sub
kpis = [
    ('A', 'Este mês', f'=SUMIFS({P("L")},{P("AJ")},Configurações!$B$4,{P("K")},"<>Transferida")'),
    ('B', 'Próximo mês', f'=SUMIFS({P("L")},{P("AJ")},Configurações!$B$4+1,{P("K")},"<>Transferida")'),
    ('C', 'Próximos 12 meses (a pagar)', f'=SUMIFS({P("L")},{P("AJ")},">="&Configurações!$B$4,{P("AJ")},"<="&(Configurações!$B$4+11),{P("K")},"<>Pago",{P("K")},"<>Transferida")'),
    ('D', 'Saldo devedor hoje', f'=SUMIFS({P("AF")},{P("K")},"<>Pago",{P("K")},"<>Transferida")'),
    ('E', 'Total investido', f'=SUMIFS({P("L")},{P("K")},"Pago")+SUM({C("E")})'),
    ('F', 'Patrimônio líquido estimado', f'=SUMIFS(Painel!$G$9:$G${8 + N_IMOVEIS},Painel!$H$9:$H${8 + N_IMOVEIS},"<>Vendido")-SUMIFS(Painel!$D$9:$D${8 + N_IMOVEIS},Painel!$H$9:$H${8 + N_IMOVEIS},"<>Vendido")'),
]
for col, rot, formula in kpis:
    a = wpa[f'{col}4']
    a.value, a.font, a.fill = rot, Font(name=FONTE, size=9, color='5F6670'), fill_kpi
    v = wpa[f'{col}5']
    v.value, v.font, v.fill, v.number_format = formula, f_kpi, fill_kpi, BRL0
    wpa.column_dimensions[col].width = 32 if col in 'AB' else 28
    a.alignment = v.alignment = Alignment(horizontal='left', vertical='center')
wpa.column_dimensions['G'].width = 20
wpa.column_dimensions['H'].width = 48
wpa.row_dimensions[5].height = 26
cabecalho(wpa, 8, ['Imóvel', 'Pago', 'A pagar (previsto)', 'Saldo devedor hoje', '% pago', 'Próximo vencimento', 'Valor de mercado', 'Situação'])
for i in range(N_IMOVEIS):
    r = 9 + i
    nome = f'A{r}'
    wpa[nome] = f'=IF(Imóveis!A{2 + i}="","",Imóveis!A{2 + i})'
    vazio = f'IF({nome}="","",'
    wpa[f'B{r}'] = f'={vazio}SUMIFS({P("L")},{P("A")},{nome},{P("K")},"Pago"))'
    wpa[f'C{r}'] = f'={vazio}SUMIFS({P("L")},{P("A")},{nome},{P("K")},"<>Pago",{P("K")},"<>Transferida"))'
    wpa[f'D{r}'] = f'={vazio}SUMIFS({P("AF")},{P("A")},{nome},{P("K")},"<>Pago",{P("K")},"<>Transferida"))'
    wpa[f'E{r}'] = f'={vazio}IF(B{r}+C{r}=0,0,B{r}/(B{r}+C{r})))'
    wpa[f'F{r}'] = f'={vazio}IF(_xlfn.MINIFS({P("AH")},{P("A")},{nome},{P("K")},"<>Pago",{P("K")},"<>Transferida")=0,"",_xlfn.MINIFS({P("AH")},{P("A")},{nome},{P("K")},"<>Pago",{P("K")},"<>Transferida")))'
    wpa[f'G{r}'] = f'={vazio}IF(N(Imóveis!M{2 + i})>0,Imóveis!M{2 + i},N(Imóveis!AF{2 + i})))'
    wpa[f'H{r}'] = f'={vazio}IF(Imóveis!O{2 + i}<>"","Vendido",IF(Imóveis!AH{2 + i}<>"OK",Imóveis!AH{2 + i},IF(COUNTIFS({P("A")},{nome},{P("K")},"Em aberto")>0,"Parcela em aberto","Em dia"))))'
    for col, fmt in zip('ABCDEFGH', [None, BRL, BRL, BRL, '0%', DATA, BRL, None]):
        estilo(wpa[f'{col}{r}'], fmt)
quebrar(wpa, f'A9:A{8 + N_IMOVEIS}')
quebrar(wpa, f'H9:H{8 + N_IMOVEIS}')
lin_v = 11 + N_IMOVEIS
wpa[f'A{lin_v - 1}'] = 'Próximos vencimentos e parcelas em aberto'
wpa[f'A{lin_v - 1}'].font = Font(name=FONTE, size=12, bold=True, color=AZUL)
cabecalho(wpa, lin_v, ['Vencimento', 'Imóvel', 'Tipo', 'Valor', 'Status'])
for k in range(15):
    r = lin_v + 1 + k
    chave = f'IFERROR(SMALL({P("AL")},{k + 1}),"")'
    idx = f'MATCH({chave},{P("AL")},0)'
    pega = lambda col: f'=IF({chave}="","",INDEX({P(col)},{idx}))'
    wpa[f'A{r}'], wpa[f'B{r}'], wpa[f'C{r}'], wpa[f'D{r}'], wpa[f'E{r}'] = pega('AH'), pega('A'), pega('B'), pega('J'), pega('K')
    for col, fmt in zip('ABCDE', [DATA, None, None, BRL, None]):
        estilo(wpa[f'{col}{r}'], fmt)
quebrar(wpa, f'B{lin_v + 1}:B{lin_v + 15}')
wpa.conditional_formatting.add(f'E{lin_v + 1}:E{lin_v + 15}', CellIsRule(operator='equal', formula=['"Em aberto"'], font=Font(color='C62F30', bold=True)))
wpa.conditional_formatting.add(f'H9:H{8 + N_IMOVEIS}', FormulaRule(formula=['AND(H9<>"",H9<>"Em dia",H9<>"Vendido")'], font=Font(color='C62F30', bold=True)))

# ordem das abas
ordem = ['Painel', 'Imóveis', 'Parcelas', 'Previsão', 'Custos', 'Remessas', 'Análise', 'Comparação', 'Financiamento', 'Configurações', 'Índices', 'Índices manuais', 'Níveis', 'Como usar', 'Listas']
wb._sheets = [wb[n] for n in ordem]
wb['Análise'].title = 'Análise'
for nome in ['Índices', 'Níveis']:
    wb[nome].sheet_properties.tabColor = '858C96'
for nome in ['Imóveis', 'Parcelas', 'Custos', 'Remessas']:
    wb[nome].sheet_properties.tabColor = 'F2A600'
wb['Painel'].sheet_properties.tabColor = AZUL
wb.active = 0
wb.save(SAIDA)
print('ok', SAIDA)

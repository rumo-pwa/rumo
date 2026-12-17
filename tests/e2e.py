# Teste no Chrome: pip install playwright && playwright install chromium   (ou CHROME=/caminho/para/chrome)
# Corre com:  python3 tests/e2e.py
import asyncio, json, datetime, os, shutil, tempfile, threading, http.server, functools
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRV = tempfile.mkdtemp()
for f in ['index.html', 'version.js', 'sw.js', 'manifest.webmanifest']: shutil.copy(os.path.join(ROOT, f), SRV)
for d in ['css', 'js', 'icons', 'vendor']: shutil.copytree(os.path.join(ROOT, d), os.path.join(SRV, d))
# Google simulado: IDs falsos, login/Picker/Drive respondidos pelo teste (sem rede real).
open(os.path.join(SRV, 'config.js'), 'w').write("self.RUMO_CONFIG = { googleClientId: 'teste.apps.googleusercontent.com', googleApiKey: 'k', googleAppId: '1' };")
RAIL = open(os.path.join(ROOT, 'tests', 'rail-exemplo.xlsx'), 'rb').read()
DRIVE = {'files': {}, 'n': 0, 'corrupt': False}
GSI = "window.google=window.google||{};google.accounts={oauth2:{initTokenClient:o=>({requestAccessToken:()=>setTimeout(()=>o.callback({access_token:'tok',expires_in:3600}),5)}),revoke:(t,cb)=>cb&&cb()}};"
GAPI = ("window.gapi={load:(n,cb)=>cb()};window.google=window.google||{};class V{setMimeTypes(){return this}setQuery(){return this}setMode(){return this}}"
        "google.picker={DocsView:V,ViewId:{DOCS:1},DocsViewMode:{LIST:1},Action:{PICKED:'picked',CANCEL:'cancel'},PickerBuilder:class{addView(){return this}setOAuthToken(){return this}"
        "setDeveloperKey(){return this}setAppId(){return this}setLocale(){return this}setTitle(){return this}setCallback(c){this.c=c;return this}"
        "build(){const c=this.c;return{setVisible:()=>setTimeout(()=>c({action:'picked',docs:[{id:'RAIL1',name:'Polarize Rail.xlsx'}]}),5)}}}};")

async def google_routes(ctx):
    from urllib.parse import urlparse, parse_qs
    await ctx.route('https://accounts.google.com/gsi/client', lambda r: r.fulfill(body=GSI, content_type='text/javascript'))
    await ctx.route('https://apis.google.com/js/api.js', lambda r: r.fulfill(body=GAPI, content_type='text/javascript'))
    async def drive(route):
        req = route.request; u = urlparse(req.url); q = parse_qs(u.query); path = u.path; m = req.method
        J = lambda o: route.fulfill(status=200, content_type='application/json', body=json.dumps(o))
        F = DRIVE['files']
        if path == '/drive/v3/files/RAIL1' and q.get('alt') == ['media']:
            return await route.fulfill(status=200, body=RAIL, content_type='application/octet-stream')
        if path == '/upload/drive/v3/files' and m == 'POST':
            ct = req.headers['content-type']; b = ct.split('boundary=')[1]
            parts = req.post_data.split('--' + b)
            meta = json.loads(parts[1].split('\r\n\r\n', 1)[1].rsplit('\r\n', 1)[0])
            body = parts[2].split('\r\n\r\n', 1)[1].rsplit('\r\n', 1)[0]
            DRIVE['n'] += 1; fid = f"C{DRIVE['n']}"
            F[fid] = {'id': fid, 'name': meta['name'], 'parents': meta['parents'], 'createdTime': f"2027-12-18T10:{DRIVE['n']:02d}:00Z",
                      'content': 'corrompido' if DRIVE['corrupt'] else body, 'trashed': False, 'kind': 'copia'}
            return await J({'id': fid, 'name': meta['name'], 'createdTime': F[fid]['createdTime']})
        if path == '/drive/v3/files' and m == 'GET':
            qq = q['q'][0]
            if 'folder' in qq: return await J({'files': [{'id': k} for k, v in F.items() if v.get('kind') == 'pasta' and not v['trashed']]})
            fs = sorted([v for v in F.values() if v.get('kind') == 'copia' and not v['trashed']], key=lambda v: v['createdTime'], reverse=True)
            return await J({'files': [{'id': v['id'], 'name': v['name'], 'createdTime': v['createdTime']} for v in fs]})
        if path == '/drive/v3/files' and m == 'POST':
            F['F1'] = {'id': 'F1', 'kind': 'pasta', 'trashed': False}
            return await J({'id': 'F1'})
        if path.startswith('/drive/v3/files/'):
            fid = path.rsplit('/', 1)[1]
            if m == 'PATCH': F[fid]['trashed'] = True; return await J({'id': fid})
            if q.get('alt') == ['media']: return await route.fulfill(status=200, body=F[fid]['content'], content_type='application/json')
            return await J({'id': fid, 'trashed': F.get(fid, {}).get('trashed', False)})
        return await route.fulfill(status=404, body='{}')
    await ctx.route('https://www.googleapis.com/**', drive)

shutil.copy(os.path.join(ROOT, 'tests', 'fixture.json'), os.path.join(SRV, 'plano-inicial.json'))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
H = functools.partial(Q, directory=SRV)
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_port}/'
SHOTS = os.path.join(ROOT, 'tests', 'shots'); os.makedirs(SHOTS, exist_ok=True)

fails = 0
def ok(c, m):
    global fails
    print('ok  ' if c else 'FAIL', m); fails += (not c)

async def main():
    async with async_playwright() as p:
        kw = {'executable_path': os.environ['CHROME']} if os.environ.get('CHROME') else {}
        b = await p.chromium.launch(args=['--no-sandbox'], **kw)
        ctx = await b.new_context(viewport={'width': 400, 'height': 860}, device_scale_factor=2, accept_downloads=True, locale='pt-PT', timezone_id='Europe/Lisbon')
        await google_routes(ctx)
        page = await ctx.new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e)))
        # Sábado 18 dez 2027, 15h40 (nos dados de exemplo: poker 15–17h)
        await page.clock.install(time=datetime.datetime(2027, 12, 18, 15, 40))
        await page.goto(URL)
        await page.wait_for_selector('#seedSite:not([hidden])')
        ok(await page.locator('#seedSite').is_visible(), 'botão do plano visível quando o ficheiro existe')
        try: await page.screenshot(path=f'{SHOTS}/0-boasvindas.png', timeout=10000)
        except Exception: print('aviso: captura do ecrã inicial falhou (só a imagem, não é uma verificação)')
        await page.click('#seedSite'); await page.click('.modal [data-r="1"]')
        await page.wait_for_selector('.checks')
        ok('Sábado' in await page.inner_text('.dayhead h1'), 'abre no dia de hoje')
        ok('Poker' in await page.inner_text('.now'), 'Agora: poker 15–17h')
        ok('Estudo de poker' in await page.inner_text('.now .nx'), 'Próximo: estudo de poker')
        ok(await page.locator('#tabs a').count() == 5, 'navegação: Hoje, Progresso, Treino, Pessoas, Poker')
        # marcar sem saltar para o topo
        await page.evaluate('window.scrollTo(0, 400)')
        y0 = await page.evaluate('scrollY')
        for i, k in enumerate(['acordei', 'rua', 'bloco1']):
            await page.click(f'.chk[data-k="{k}"] .row')
            await page.wait_for_selector(f'.stat:has-text("{i+1}/7")')
        ok(abs(await page.evaluate('scrollY') - y0) < 5, 'marcar tarefa não salta para o topo')
        ok(await page.evaluate("document.activeElement?.dataset?.f") == 't-bloco1', 'foco mantém-se na tarefa')
        await page.click('.chk[data-k="estudoPoker"] .add')
        await page.wait_for_selector('#toast:has-text("Desfazer")')
        await page.wait_for_selector('.stat:has-text("4/7")')
        ok('1 h' in await page.inner_text('.chk[data-k="estudoPoker"] .dur'), 'estudo 1 h na linha')
        # editar n/a
        await page.click('#editChecks')
        await page.click('.chk[data-k="mobilidade"] .row')
        await page.click('#editChecks')
        await page.wait_for_selector('.stat:has-text("4/6")')
        ok(await page.locator('.chk.na[data-k="mobilidade"]').count() == 1, 'n/a pelo modo Editar')
        await page.evaluate('window.scrollTo(0, 0)')
        await page.screenshot(path=f'{SHOTS}/1-hoje.png')
        await page.screenshot(path=f'{SHOTS}/1b-hoje-inteiro.png', full_page=True)
        await page.reload(); await page.wait_for_selector('.checks')
        ok('4/6' in await page.inner_text('.hero'), 'mantém depois de recarregar')
        # offline
        await page.wait_for_function('navigator.serviceWorker && navigator.serviceWorker.controller !== null', timeout=10000)
        await ctx.set_offline(True)
        await page.reload(); await page.wait_for_selector('.checks')
        ok('4/6' in await page.inner_text('.hero'), 'funciona offline')
        await ctx.set_offline(False)
        # dia seguinte, exame
        await page.click('[data-go="1"]'); await page.wait_for_selector('.dayhead h1:has-text("Domingo")')
        ok('Disciplina A (só manhã)' in await page.inner_text('.duo'), 'domingo: estudo do calendário')
        await page.goto(URL + '#hoje/2028-01-05'); await page.wait_for_selector('.pill.exam')
        await page.click('.sched-d summary')
        await page.screenshot(path=f'{SHOTS}/2-exame.png', full_page=True)
        # calendário mensal
        await page.goto(URL + '#calendario'); await page.wait_for_selector('.grid')
        ok(await page.locator('.cell:not(.empty)').count() == 31, 'dezembro com 31 dias')
        ok(await page.locator('.cell.today').count() == 1, 'hoje marcado')
        await page.screenshot(path=f'{SHOTS}/3-calendario.png', full_page=True)
        await page.click('[data-ym="2028-01"]'); await page.wait_for_selector('.mh h2:has-text("janeiro")')
        ok(await page.locator('.grid .mk.exam').count() == 4, 'janeiro com os 4 exames marcados')
        await page.click('.cell:has-text("5") >> nth=0')
        await page.wait_for_selector('.dayhead')
        ok('Quarta' in await page.inner_text('.dayhead h1'), 'tocar num dia abre esse dia')
        # eventos de outro calendário: lembrete (aniversário) e compromisso
        import json as _j, tempfile as _t
        evf = _t.NamedTemporaryFile('w', suffix='.json', delete=False)
        _j.dump({'app': 'rumo', 'kind': 'eventos', 'eventos': [
            {'date': '2028-01-05', 'texto': 'Aniversário Ana', 'gid': 'a'},
            {'date': '2028-01-05', 'texto': 'Consulta dentista', 'inicio': '9h00', 'fim': '10h00', 'gid': 'b'}]}, evf); evf.close()
        await page.goto(URL + '#dados'); await page.wait_for_selector('#import')
        async with page.expect_file_chooser() as fc: await page.click('#import')
        await (await fc.value).set_files(evf.name)
        await page.click('.modal [data-r="1"]'); await page.wait_for_selector('#toast:has-text("2 adicionados")')
        await page.goto(URL + '#hoje/2028-01-05'); await page.wait_for_selector('.pill.gift')
        ok('Aniversário Ana' in await page.inner_text('.pill.gift'), 'aniversário aparece no dia')
        ok('Consulta dentista' in (await page.text_content('.sched-d') or ''), 'consulta no horário do dia')
        await page.goto(URL + '#calendario'); await page.wait_for_selector('.grid')
        await page.click('[data-ym="2028-01"]'); await page.wait_for_selector('.grid .mk.gift')
        ok('Aniversário Ana' in await page.inner_text('main'), 'aniversário na lista do mês')
        await page.screenshot(path=f'{SHOTS}/3b-aniversario.png', full_page=True)
        # ---- fase 2: treino ----
        await page.goto(URL + '#hoje'); await page.wait_for_selector('.reg')
        await page.click('.reg'); await page.wait_for_selector('.exf')
        ok('Força C' in await page.inner_text('.sec-h h2'), 'sábado: treino Força C')
        f = page.locator('form.exf').first
        for i, v in enumerate(['8', '8', '7', '6']): await f.locator(f'input[name="s{i}"]').fill(v)
        await f.locator('.dif.dificil').click()
        await f.locator('button.primary').click()
        await page.wait_for_selector('.exrow.done')
        ok('8 · 8 · 7 · 6' in await page.inner_text('.exrow.done'), 'registo de séries')
        await page.screenshot(path=f'{SHOTS}/5-treino-forca.png', full_page=True)
        await page.goto(URL + '#treino/corrida'); await page.wait_for_selector('#runForm')
        await page.fill('#runForm input[name="km"]', '5'); await page.click('#runForm button.primary')
        await page.wait_for_selector('#toast:has-text("duração é obrigatória")')
        ok(await page.locator('.hist li:has-text("5 km")').count() == 0, 'corrida sem duração é recusada')
        await page.fill('#runForm input[name="km"]', '5,2'); await page.fill('#runForm input[name="min"]', '29')
        await page.click('#runForm button.primary'); await page.wait_for_selector('.hist li:has-text("5,2 km")')
        ok('5:35/km' in await page.inner_text('.hist'), 'corrida com ritmo')
        await page.screenshot(path=f'{SHOTS}/6-corrida.png', full_page=True)
        await page.goto(URL + '#treino/mobilidade'); await page.wait_for_selector('#testForm')
        await page.fill('#testForm input[name="joelho"]', '6'); await page.select_option('#testForm select[name="wallangel"]', '1')
        await page.click('#testForm button.primary'); await page.wait_for_selector('#toast:has-text("2 testes")')
        ok(True, 'testes de mobilidade guardados')
        await page.screenshot(path=f'{SHOTS}/7-mobilidade.png', full_page=True)
        await page.goto(URL + '#treino/peso'); await page.wait_for_selector('#wForm')
        await page.fill('#wForm input[name="kg"]', '73,4'); await page.click('#wForm button.primary')
        await page.wait_for_selector('.kpis:has-text("73,4")')
        ok(True, 'peso guardado')
        # repetir última: no dia seguinte, a mesma sessão preenche com um toque
        await page.goto(URL + '#treino/forca'); await page.wait_for_selector('#tDate')
        await page.fill('#tDate', '2027-12-25'); await page.dispatch_event('#tDate', 'change')
        await page.wait_for_selector('[data-repeat]')
        f2 = page.locator('form.exf').first
        ok(await f2.locator('input[name="s0"]').input_value() == '', 'campos vazios até tocar em Repetir última')
        await f2.locator('[data-repeat]').click()
        ok([await f2.locator(f'input[name="s{i}"]').input_value() for i in range(4)] == ['8', '8', '7', '6'], 'Repetir última preenche as séries')
        await page.fill('#tDate', '2027-12-18'); await page.dispatch_event('#tDate', 'change')
        await page.goto(URL + '#treino/ex/Flex%C3%B5es%20com%20pausa'); await page.wait_for_selector('.chart')
        ok(await page.locator('.chart').count() == 2, 'gráficos por exercício')
        await page.goto(URL + '#progresso'); await page.wait_for_selector('.area')
        txt = await page.inner_text('main')
        ok('Nível geral' in txt and 'meta por definir' in txt, 'Progresso com níveis e meta por definir')
        wa = page.locator('.goals li:has-text("Wall angel")')
        ok((await wa.locator('.gt b').inner_text()) == '1000', 'wall angel sim = 1000')
        await page.screenshot(path=f'{SHOTS}/8-progresso.png', full_page=True)
        await page.click('[data-meta="maos"]'); await page.fill('#askIn', '-3'); await page.click('.modal [data-r="1"]')
        await page.wait_for_function("!document.body.innerText.includes('meta por definir')")
        ok(True, 'definir meta das mãos')
        await page.reload(); await page.wait_for_selector('.area')
        ok('meta por definir' not in await page.inner_text('main'), 'meta definida persiste')
        # ---- personalizar dia ----
        await page.goto(URL + '#hoje'); await page.wait_for_selector('.dayhead')
        await page.click('a[href="#dia/2027-12-18"]'); await page.wait_for_selector('.cat')
        ok(await page.locator('.cat').count() == 5 and await page.locator('main input').count() == 0, 'mostra o plano herdado sem campos de edição')
        txt = await page.inner_text('main')
        ok('Calendário do plano' in txt and 'Força C' in txt, 'cada valor diz de onde vem')
        est0 = await page.inner_text('[data-cat-sec="estudo"] .cat-h b'); pok0 = await page.inner_text('[data-cat-sec="poker"] .cat-h b')
        await page.click('[data-toggle="treino"]'); await page.click('[data-cat="treino"][data-v="Descanso"]')
        ok('Alterado por ti' in await page.inner_text('[data-cat-sec="treino"]'), 'treino alterado')
        ok(await page.inner_text('[data-cat-sec="estudo"] .cat-h b') == est0 and await page.inner_text('[data-cat-sec="poker"] .cat-h b') == pok0, 'estudo e poker ficam iguais')
        ok(await page.locator('.prev li.treino:has-text("Descanso")').count() == 1 and await page.locator('.prev li:has-text("Treino: Descanso")').count() == 0, 'pré-visualização atualiza logo (Descanso sem "Treino:")')
        await page.click('[data-toggle="poker"]'); await page.click('[data-cat="poker"][data-v="folga"]')
        ok(await page.locator('.prev li.poker').count() == 0, 'folga tira o poker da pré-visualização')
        await page.click('[data-cat="poker"][data-v="plano"]')
        ok(await page.inner_text('[data-cat-sec="poker"] .cat-h b') == pok0 and 'Calendário do plano' in await page.inner_text('[data-cat-sec="poker"]'), '"Como no plano" repõe a categoria')
        await page.click('#evAdd'); await page.fill('#evForm input[name="texto"]', 'Consulta')
        await page.fill('#evForm input[name="inicio"]', '15:00'); await page.fill('#evForm input[name="fim"]', '16:00')
        await page.click('#evForm button.primary'); await page.wait_for_selector('.evlist li:has-text("Consulta")')
        ok(await page.locator('.warnline').count() == 1, 'aviso de conflito com o horário')
        await page.click('[data-toggle="notas"]'); await page.click('[data-cat="notas"][data-v="texto"]')
        await page.fill('input[data-in="notas"]', 'Levar exames'); await page.press('input[data-in="notas"]', 'Tab')
        await page.wait_for_selector('[data-cat-sec="notas"] .cat-h b:has-text("Levar exames")')
        prev = [x.strip() for x in await page.locator('.prev li .l').all_inner_texts()]
        await page.screenshot(path=f'{SHOTS}/9-personalizar-dia.png', full_page=True)
        # sair sem guardar pede confirmação
        await page.click('#tabs a[href="#progresso"]'); await page.wait_for_selector('.modal')
        await page.click('.modal [data-r="0"]')
        ok(await page.locator('.cat').count() == 5 and 'Alterado por ti' in await page.inner_text('[data-cat-sec="treino"]'), 'pede confirmação ao sair e mantém o rascunho')
        await page.click('#saveDay'); await page.wait_for_selector('.pill.event')
        await page.click('.sched-d summary')
        after = [x.strip() for x in await page.locator('.sched-d .sched li .l').all_inner_texts()]
        ok(prev == after, 'pré-visualização = horário depois de guardar')
        ok('Consulta' in await page.inner_text('.now'), 'Agora: a consulta')
        ok(await page.locator('.sched li.conf:has-text("Poker")').count() == 1, 'poker das 15h riscado')
        ok('Levar exames' in await page.inner_text('.pills'), 'nota do dia')
        ok('4/' in await page.inner_text('.hero'), 'checklist não perdeu o que estava feito')
        await page.reload(); await page.wait_for_selector('.pill.event')
        ok('Descanso' in await page.inner_text('.duo'), 'alterações mantêm-se depois de recarregar')
        await page.screenshot(path=f'{SHOTS}/10-hoje-consulta.png')
        # cancelar alterações não grava
        await page.click('a[href="#dia/2027-12-18"]'); await page.wait_for_selector('.cat')
        await page.click('[data-toggle="acordar"]'); await page.click('[data-cat="acordar"][data-v="livre"]')
        await page.click('#discard'); await page.wait_for_selector('.dayhead')
        ok('Dia livre' not in await page.inner_text('main'), 'cancelar alterações não grava nada')
        # ecrã pequeno
        await page.set_viewport_size({'width': 360, 'height': 740})
        await page.click('a[href="#dia/2027-12-18"]'); await page.wait_for_selector('.cat')
        await page.click('[data-toggle="poker"]'); await page.click('[data-cat="poker"][data-v="horario"]')
        ok(await page.evaluate('document.documentElement.scrollWidth') <= 360, 'cabe num Android pequeno (360 px)')
        await page.screenshot(path=f'{SHOTS}/9b-personalizar-360.png', full_page=True)
        await page.click('#discard'); await page.wait_for_selector('.dayhead')
        await page.set_viewport_size({'width': 400, 'height': 860})
        # ---- boneco animado ----
        await page.goto(URL + '#treino/forca'); await page.wait_for_selector('[data-sess="forca-c"]')
        ok('Sem treino de força' in await page.inner_text('main'), 'dia com Descanso: sem treino de força proposto')
        await page.click('[data-sess="forca-c"]'); await page.wait_for_selector('.exf')
        await page.locator('.exf .how summary').first.click()
        await page.wait_for_selector('.exf .how[open] svg.anim')
        a1 = await page.locator('.exf .how[open] svg.anim .fig').first.inner_html()
        await page.wait_for_timeout(700)
        a2 = await page.locator('.exf .how[open] svg.anim .fig').first.inner_html()
        ok(a1 != a2, 'boneco anima ao expandir')
        ok('youtube.com/results' in (await page.locator('.exf .how[open] a.yt').first.get_attribute('href')), 'link para vídeos')
        await page.locator('.exf .how[open]').first.screenshot(path=f'{SHOTS}/11-boneco.png')
        # o plano já não usa a mesa
        await page.goto(URL + '#treino/forca'); await page.wait_for_selector('.exf')
        ok('mesa' not in (await page.inner_text('main')).lower(), 'nenhum exercício depende da mesa')
        # ---- fase 3: poker e cópias no Drive (Google simulado) ----
        await page.goto(URL + '#poker'); await page.wait_for_selector('#pickRail')
        await page.click('#pickRail'); await page.wait_for_selector('.pk-big')
        pk = await page.inner_text('main')
        ok('150 €' in pk and '40 €' in pk and '5,5 h' in pk, 'poker: minha parte 150 €, mesa 40 €, 5,5 h este mês')
        ok('350 €' in pk and '8000' in pk.replace('\u00a0', '').replace(' ', ''), 'poker: este ano 350 € e 8000 mãos')
        ok('Estudo este mês' in pk and '1 h' in pk, 'estudo do mês vem da app')
        await page.screenshot(path=f'{SHOTS}/12-poker.png', full_page=True)
        await page.wait_for_function("document.querySelector('#toast') && document.querySelector('#toast').innerText.includes('Drive')", timeout=10000)
        ok(len([f for f in DRIVE['files'].values() if f.get('kind') == 'copia']) == 1, 'cópia semanal automática depois de atualizar')
        # já há 1; junta 8 antigas → ao fazer outra, ficam as 8 mais recentes
        for k in range(8):
            DRIVE['files'][f'O{k}'] = {'id': f'O{k}', 'name': f'velha{k}', 'parents': ['F1'], 'createdTime': f'2027-11-0{k+1}T00:00:00Z', 'content': '{}', 'trashed': False, 'kind': 'copia'}
        await page.goto(URL + '#dados'); await page.wait_for_selector('#gBackup')
        await page.click('#gBackup'); await page.wait_for_selector('#toast:has-text("confirmada")')
        live = [f for f in DRIVE['files'].values() if f.get('kind') == 'copia' and not f['trashed']]
        trashed = sorted(f['id'] for f in DRIVE['files'].values() if f['trashed'])
        ok(len(live) == 8 and trashed == ['O0', 'O1'], 'guarda as 8 mais recentes; as mais antigas vão para o lixo')
        DRIVE['corrupt'] = True
        await page.click('#gBackup'); await page.wait_for_selector('#toast:has-text("não ficou confirmada")')
        tr = sorted(f['id'] for f in DRIVE['files'].values() if f['trashed'])
        ok([x for x in tr if x.startswith('O')] == ['O0', 'O1'], 'cópia não confirmada: não apaga nenhuma antiga')
        ok(len([x for x in tr if x.startswith('C')]) == 1, 'a cópia falhada vai para o lixo (não aparece para restaurar)')
        ok('Falhou a última cópia' in await page.inner_text('main'), 'erro da cópia visível em Dados')
        DRIVE['corrupt'] = False
        await page.screenshot(path=f'{SHOTS}/13-dados-google.png', full_page=True)
        # restaurar do Drive noutro telemóvel
        ctx3 = await b.new_context(viewport={'width': 400, 'height': 860}); await google_routes(ctx3)
        p3 = await ctx3.new_page(); await p3.clock.install(time=datetime.datetime(2027, 12, 18, 16, 0))
        await p3.goto(URL); await p3.wait_for_selector('#impDrive')
        await p3.route('**/plano-inicial.json', lambda r: r.fulfill(status=404, body='nao'))
        await p3.reload(); await p3.wait_for_selector('#impDrive'); await p3.wait_for_timeout(500)
        ok(not await p3.locator('#seedSite').is_visible(), 'sem o ficheiro do plano, o botão não aparece (como no GitHub Pages)')
        await p3.wait_for_function('navigator.serviceWorker.controller !== null')  # a 1.ª instalação já não recarrega a página
        await p3.click('#impDrive'); await p3.wait_for_selector('#askIn'); await p3.fill('#askIn', '1'); await p3.click('.modal [data-r="1"]')
        await p3.wait_for_selector('.modal:has-text("Restaurar")'); await p3.click('.modal [data-r="1"]')
        await p3.wait_for_selector('.checks')
        ok('4/' in await p3.inner_text('.hero'), 'restaurar do Drive noutro telemóvel')
        await ctx3.close()
        # ---- fase 4: pessoas e horário ----
        await page.goto(URL + '#hoje'); await page.wait_for_selector('.dayhead')
        ok(await page.locator('section:has(h2:has-text("Hoje liga a")) li:has-text("Pessoa A")').count() == 1, 'Hoje liga a: Pessoa A')
        await page.click('section:has(h2:has-text("Hoje liga a")) [data-talk]'); await page.wait_for_selector('#toast:has-text("Falaste")')
        ok(await page.locator('h2:has-text("Hoje liga a")').count() == 0, 'depois de "Falei" sai da lista de hoje')
        await page.click('#tabs a[href="#pessoas"]'); await page.wait_for_selector('.people')
        ok('daqui a 7 dias' in await page.inner_text('.people'), 'próximo contacto daqui a 7 dias')
        await page.click('a[href="#pessoas/nova"]'); await page.wait_for_selector('#pForm')
        await page.fill('#pForm input[name="nome"]', 'Pessoa B'); await page.fill('#pForm input[name="cada"]', '14'); await page.click('#pForm button.primary')
        await page.wait_for_selector('.people li:has-text("Pessoa B")')
        ok('hoje' in await page.inner_text('.people li:has-text("Pessoa B")'), 'pessoa nova: é para contactar hoje')
        await page.screenshot(path=f'{SHOTS}/14-pessoas.png', full_page=True)
        await page.goto(URL + '#progresso'); await page.wait_for_selector('.area')
        ok('Sem pessoas' not in await page.inner_text('main') and await page.locator('.goals li:has-text("contactadas a tempo")').count() == 1, 'nível Social no Progresso')
        # horário semanal: nova versão a partir de 7 fev 2028 com aulas
        await page.goto(URL + '#calendario'); await page.click('a[href="#horario"]'); await page.wait_for_selector('#newV')
        ok('em uso' in await page.inner_text('main'), 'versão em uso listada')
        await page.click('#newV'); await page.fill('#askIn', '2028-02-07'); await page.click('.modal [data-r="1"]')
        await page.wait_for_selector('.hrows')
        lbl = page.locator('.hrow').nth(4).locator('[data-lbl]')
        await lbl.fill('Aulas'); await page.click('#copyWeek'); await page.wait_for_selector('#toast:has-text("Copiado")')
        await page.fill('#hName', 'Aulas 2.º semestre')
        await page.screenshot(path=f'{SHOTS}/15-horario.png', full_page=True)
        await page.click('#hSave'); await page.wait_for_selector('.navlist li:has-text("Aulas 2.º semestre")')
        await page.goto(URL + '#hoje/2028-02-09'); await page.wait_for_selector('.sched-d'); await page.click('.sched-d summary')
        ok(await page.locator('.sched li:has-text("Aulas")').count() >= 1, 'quarta 9 fev usa o horário novo')
        await page.goto(URL + '#hoje/2028-02-04'); await page.wait_for_selector('.sched-d'); await page.click('.sched-d summary')
        ok(await page.locator('.sched li:has-text("Aulas")').count() == 0, 'antes de 7 fev fica o horário antigo')
        await page.goto(URL + '#hoje'); await page.wait_for_selector('.dayhead')
        # exportar
        await page.goto(URL + '#dados'); await page.wait_for_selector('#export')
        async with page.expect_download() as d: await page.click('#export')
        path = await (await d.value).path()
        data = json.load(open(path))
        ok(any(x['date'] == '2027-12-18' and x['studyMin'] == 60 for x in data['stores']['days']), 'exportação tem o dia')
        ok(len(data['stores']['workouts']) == 2 and len(data['stores']['tests']) == 2, 'exportação tem treinos e testes')
        await page.screenshot(path=f'{SHOTS}/4-dados.png', full_page=True)
        # restaurar noutro browser
        ctx2 = await b.new_context(viewport={'width': 400, 'height': 860})
        p2 = await ctx2.new_page()
        await p2.clock.install(time=datetime.datetime(2027, 12, 18, 16, 0))
        await p2.goto(URL); await p2.wait_for_selector('#seedSite:not([hidden])')  # ecrã inicial pronto
        async with p2.expect_file_chooser() as fc: await p2.click('#imp')
        await (await fc.value).set_files(path); await p2.click('.modal [data-r="1"]')
        await p2.wait_for_selector('.checks')
        ok('4/6' in await p2.inner_text('.hero'), 'restauro completo noutro browser')
        await ctx2.close()
        # nova versão
        vf = os.path.join(SRV, 'version.js'); v = open(vf).read()
        open(vf, 'w').write(v.replace("RUMO_VERSION = '", "RUMO_VERSION = 'teste-"))
        await page.goto(URL + '#hoje'); await page.wait_for_selector('.checks')
        await page.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())")
        await page.wait_for_selector('#banner:not([hidden])', timeout=15000)
        ok('Nova versão' in await page.inner_text('#banner'), 'aviso de nova versão')
        await page.click('#banner button')
        await page.wait_for_function("self.RUMO_VERSION.startsWith('teste-')", timeout=15000)
        await page.wait_for_selector('.checks')
        ok('4/6' in await page.inner_text('.hero'), 'atualizou sem perder dados')
        # 8 dias depois, app reaberta (sem sessão do Google): aviso da cópia semanal com um toque
        await page.clock.fast_forward(8 * 24 * 3600 * 1000)
        await page.goto(URL + '#hoje'); await page.reload(); await page.wait_for_selector('#banner:not([hidden])')
        ok('Cópia semanal' in await page.inner_text('#banner'), 'aviso de cópia semanal em atraso')
        n0 = len([f for f in DRIVE['files'].values() if f.get('kind') == 'copia'])
        await page.click('#banner button'); await page.wait_for_selector('#toast:has-text("Cópia semanal guardada")')
        ok(len([f for f in DRIVE['files'].values() if f.get('kind') == 'copia']) == n0 + 1, 'um toque faz a cópia semanal')
        ok(not errs, f'sem erros de JS {errs}')
        await b.close()

asyncio.run(main())
srv.shutdown(); shutil.rmtree(SRV, ignore_errors=True)
raise SystemExit(1 if fails else 0)

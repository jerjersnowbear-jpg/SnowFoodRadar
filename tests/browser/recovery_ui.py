"""Real browser pointer/touch interactions, using bundled app and a disposable DB."""
import functools, http.server, pathlib, threading, json
from playwright.sync_api import sync_playwright, expect
root = pathlib.Path(__file__).resolve().parents[2] / 'app/src/main/assets/www'
class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
url=f'http://127.0.0.1:{server.server_port}'
with sync_playwright() as p:
    browser=p.chromium.launch(args=['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    for width,height in [(390,844),(768,900)]:
        ctx=browser.new_context(viewport={'width':width,'height':height},has_touch=True,is_mobile=True)
        page=ctx.new_page()
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('**/*',lambda route:route.continue_() if route.request.url.startswith(url) else route.abort())
        page.goto(url,wait_until='domcontentloaded')
        expect(page.locator('html')).to_have_attribute('data-ui-ready','true',timeout=15000)
        for tab in ['inbox','nearby','tours','you','map']:
            page.locator(f'#tabs [data-tab="{tab}"]').tap()
            expect(page.locator(f'#view-{tab}')).to_have_class('view on' if tab!='map' else __import__('re').compile(r'\bon\b'))
        page.locator('#tabs [data-tab=tours]').tap()
        page.locator('[data-act=tour-new]').first.tap()
        page.locator('#tour-name').fill('Pie adventure')
        page.locator('#dialog [data-dlg="1"]').tap()
        page.locator('[data-act=tour-add-stop]').tap()
        page.locator('#stop-name').fill('Bakery')
        page.locator('#stop-address').fill('28 W Old St, Petersburg, VA')
        page.locator('#stop-dish').fill('Apple pie')
        page.locator('#dialog [data-dlg="1"]').tap()
        expect(page.locator('#view-tours')).to_contain_text('Apple pie')
        page.locator('[data-act=tour-visit]').tap()
        expect(page.locator('#view-tours')).to_contain_text('1 of 1 stops visited')
        page.locator('#tabs [data-tab=inbox]').tap()
        page.locator('[data-act=add-url]').tap()
        expect(page.locator('#toast')).to_contain_text('Paste a link first')
        expect(page.locator('#add-feedback')).to_have_text('Paste a link first')
        expect(page.locator('#add-feedback')).to_be_visible()
        page.locator('#tabs [data-tab=you]').tap()
        page.locator('[data-act=appearance][data-v=light]').tap()
        expect(page.locator('html')).to_have_attribute('data-appearance','light')
        page.locator('[data-act=appearance][data-v=dark]').tap()
        expect(page.locator('html')).to_have_attribute('data-appearance','dark')
        page.locator('#tabs [data-tab=map]').tap()
        expect(page.locator('[data-act=load-samples]').first).to_be_visible()
        page.locator('#map-empty [data-act=load-samples]').tap()
        page.locator('#tabs [data-tab=inbox]').tap()
        first=page.locator('#view-inbox [data-act=open-place]').first
        expect(first).to_be_visible()
        first.tap()
        expect(page.locator('#sheet')).to_have_class(__import__('re').compile(r'\bshow\b'))
        page.locator('#sheet [data-act=edit-place]').tap()
        expect(page.locator('#dialog')).to_have_class(__import__('re').compile(r'\bshow\b'))
        page.locator('#dialog [data-dlg="0"]').tap()
        page.evaluate('SnowApp.onBack()')
        page.locator('#tabs [data-tab=you]').tap()
        expect(page.locator('#view-you')).to_be_visible()
        page.wait_for_timeout(500)
        before=page.evaluate("JSON.parse(localStorage.getItem('snowfood.db')).places.length")
        assert before>0
        page.reload(wait_until='domcontentloaded')
        expect(page.locator('html')).to_have_attribute('data-ui-ready','true')
        page.locator('#tabs [data-tab=inbox]').tap()
        assert page.evaluate("JSON.parse(localStorage.getItem('snowfood.db')).places.length")==before
        page.locator('#tabs [data-tab=tours]').tap()
        expect(page.locator('#view-tours')).to_contain_text('Pie adventure')
        assert not errors, errors
        print(f'PASS actual touch UI and saved data: {width}x{height}',flush=True)
        ctx.close()
    browser.close()
server.shutdown()

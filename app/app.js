import * as clickgo from 'clickgo';
import mainFrm from './form/main';
export default class extends clickgo.core.AbstractApp {
    async main() {
        clickgo.theme.setMain('oklch(.78 .13 175)');
        const savedTheme = clickgo.storage.get(this, 'theme');
        const dark = savedTheme === 'dark' || (savedTheme !== 'light' && clickgo.dom.is.dark);
        await clickgo.theme.setGlobal(dark ? '/clickgo/theme/software-dark' : '/clickgo/theme/software-light', this);
        await this.run(await clickgo.form.create(this, mainFrm));
    }
}

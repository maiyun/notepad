import * as clickgo from 'clickgo';
import mainFrm from './form/main';
export default class extends clickgo.core.AbstractApp {
    async main() {
        clickgo.theme.setMain('oklch(.78 .13 175)');
        await clickgo.theme.setGlobal(clickgo.dom.is.dark ? '/clickgo/theme/dark' : '/clickgo/theme/software-light', this);
        await this.run(await clickgo.form.create(this, mainFrm));
    }
}

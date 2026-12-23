import * as clickgo from 'clickgo';
import mainFrm from './form/main';
export default class extends clickgo.core.AbstractApp {
    async main() {
        clickgo.theme.setMain('oklch(.78 .13 175)', undefined, this);
        const savedTheme = await clickgo.storage.get(this, 'theme');
        const mode = savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : 'system';
        await clickgo.theme.applyMode(this, mode, {
            'light': '/clickgo/theme/software-light',
            'dark': '/clickgo/theme/software-dark',
        });
        await this.run(await clickgo.form.create(this, mainFrm));
    }
}

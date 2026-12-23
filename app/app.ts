import * as clickgo from 'clickgo';
import mainFrm from './form/main';

// --- 编译 cga ---
// --- clickgo --app ./app --save ./web/app ---

export default class extends clickgo.core.AbstractApp {

    public async main(): Promise<void> {
        clickgo.theme.setMain('oklch(.78 .13 175)', undefined, this);
        const savedTheme = await clickgo.storage.get<string>(this, 'theme');
        const mode: clickgo.theme.TThemeMode = savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : 'system';
        await clickgo.theme.applyMode(this, mode, {
            'light': '/clickgo/theme/software-light',
            'dark': '/clickgo/theme/software-dark',
        });
        await this.run(await clickgo.form.create(this, mainFrm));
    }

}

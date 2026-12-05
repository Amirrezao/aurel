/** The about page: the house's story, with the shared sound, polish and scroll memory. */
import { PageBase } from './page-base';

export class Component extends PageBase {
  componentDidMount(): void { this.baseMount(); }
  componentWillUnmount(): void { this.baseUnmount(); }

  renderVals() {
    const accent = typeof this.props.accent === 'string' ? this.props.accent : '#C9A77A';
    return Object.assign(this.soundVals(), { accent: this.p3(accent) });
  }
}

// jsdom has the element but not the method. Modality itself is checked in the app tests.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', '') }

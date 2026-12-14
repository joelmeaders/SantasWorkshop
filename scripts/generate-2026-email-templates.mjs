import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const directory = new URL('../santashop-admin/src/assets/email-templates/2026/', import.meta.url);
const address = '1812 35th Street, Denver, CO 80216';

// Historical content: 0b53b93^:santashop-functions/src/utility/assets/reg-conf-email.json.
const app = '{{registrationUrl}}';
const website = 'https://www.denversantaclausshop.org/';
// Original hosted DSCS logo from the 2025 email.
const logo =
	'https://storage.googleapis.com/santas-workshop-193b5.appspot.com/public/dscs_logo_email.png';
const facebook = 'https://www.facebook.com/denversantaclausshop/';
const map =
	'https://www.google.com/maps/search/?api=1&query=1812%2035th%20Street%20Denver%20CO%2080216';
function seasonalCopy(language) {
	const text = (english, spanish) => language === 'es' ? spanish : english;
	return {
		dates: text(
			'Shop dates: December 11, 12, 14, and 15, 2026.',
			'Fechas de la tienda: 11, 12, 14 y 15 de diciembre de 2026.',
		),
		waitingList: {
			title: text('More appointment times are open!', '¡Hay más horarios disponibles!'),
			intro: text(
				'We added more spots at the Denver Santa Claus Shop. These spots will fill very fast. Visit the site now to choose a date and time and finish your registration.',
				'Agregamos más lugares en Denver Santa Claus Shop. Se llenarán muy rápido. Entra al sitio ahora para elegir una fecha y hora y terminar tu registro.',
			),
			booking: text(
				'Choose an available appointment time when registering.',
				'Elige una hora de cita disponible al inscribirte.',
			),
			notice: text('This email does not save a spot for you.', 'Este correo no reserva un lugar para ti.'),
			button: text('Choose a date and time', 'Elegir fecha y hora'),
			manage: text('Manage waiting list emails', 'Administrar correos de la lista de espera'),
			faq: text('Questions? Read our FAQ', '¿Tienes preguntas? Lee las preguntas frecuentes'),
			faqUrl: text(
				'https://denversantaclausshop.org/faq-english/',
				'https://denversantaclausshop.org/faq-espanol/',
			),
			footer: text(
				'You received this email because you joined our waiting list. You can leave the list at any time.',
				'Recibiste este correo porque te uniste a nuestra lista de espera. Puedes salir de la lista en cualquier momento.',
			),
			team: text('Your Denver Santa Claus Shop volunteers', 'Tus voluntarios de Denver Santa Claus Shop'),
		},
		tradition: text('A Denver holiday tradition', 'Una tradición navideña de Denver'),
		mission: text('A Toy for Every Girl & Boy', 'Un juguete para cada niña y niño'),
		greeting: text('Hello {{firstName}},', 'Hola {{firstName}}:'),
		confirmation: {
			title: text(
				'A little holiday magic.<br>A place for your family.',
				'Un poquito de magia.<br>Un lugar para tu familia.',
			),
			subject: text('Your {{eventName}} ticket is here', 'Tu boleto para {{eventName}} ya está aquí'),
			preview: text(
				'Your appointment, your ticket, and a little holiday cheer — all in one place.',
				'Tu cita, tu boleto y un poquito de alegría navideña, en un solo lugar.',
			),
			intro: text(
				'You’re registered for {{eventName}}! We look forward to welcoming your family and helping make the season a little brighter.',
				'¡Tu inscripción para {{eventName}} está lista! Nos encantará recibir a tu familia y compartir un poco de alegría esta temporada.',
			),
		},
		reminder: {
			title: text(
				'Your visit is coming up.<br>Let’s get ready for joy.',
				'Tu visita se acerca.<br>¡Preparémonos para la alegría!',
			),
			subject: text('A friendly reminder: your {{eventName}} visit', 'Te recordamos tu visita a {{eventName}}'),
			preview: text(
				'Keep your ticket handy. Here is everything you need for your visit.',
				'Ten tu boleto a mano. Aquí encontrarás lo que necesitas para tu visita.',
			),
			intro: text(
				'We’re getting ready to welcome you to {{eventName}}. Here’s a friendly reminder of your appointment and what to bring.',
				'Nos estamos preparando para recibirte en {{eventName}}. Te recordamos tu cita y lo que necesitas traer.',
			),
		},
		cancellation: {
			title: text('Plans change.<br>We understand.', 'Los planes cambian.<br>Lo entendemos.'),
			subject: text(
				'Your {{eventName}} registration was cancelled',
				'Tu inscripción para {{eventName}} fue cancelada',
			),
			preview: text(
				'Your previous appointment and ticket are no longer valid. You can register again if your plans change.',
				'Tu cita y tu boleto anteriores ya no son válidos. Puedes inscribirte de nuevo si cambian tus planes.',
			),
			intro: text(
				'Your registration for {{eventName}} has been cancelled. Your previous appointment is no longer reserved, and your previous ticket and confirmation code are no longer valid.',
				'Tu inscripción para {{eventName}} fue cancelada. Tu cita anterior ya no está reservada, y tu boleto y código de confirmación anteriores ya no son válidos.',
			),
		},
		appointment: text('YOUR APPOINTMENT', 'TU CITA'),
		previous: text('CANCELLED APPOINTMENT', 'CITA CANCELADA'),
		timezone: text('Denver time · Mountain Time', 'Hora de Denver · Hora de la Montaña'),
		ticket: text('Your holiday ticket', 'Tu boleto navideño'),
		ticketHelp: text(
			'Show this QR code when you arrive. Keep the confirmation code below handy, too.',
			'Muestra este código QR al llegar. Ten también a mano el código de confirmación que aparece abajo.',
		),
		qrAlt: text('Your personal check-in QR code', 'Tu código QR personal para el ingreso'),
		code: text('CONFIRMATION CODE', 'CÓDIGO DE CONFIRMACIÓN'),
		bring: text('Three things to bring', 'Tres cosas que debes traer'),
		items: [
			text('This ticket and QR code', 'Este boleto y código QR'),
			text('Your photo ID', 'Tu identificación con foto'),
			text(
				'Proof of each child’s age, such as a birth certificate or a school or medical form. Bring a copy or photo of the birth certificate, not the original.',
				'Un comprobante de la edad de cada niño, como un acta de nacimiento o un formulario escolar o médico. Trae una copia o foto del acta de nacimiento, no el original.',
			),
		],
		punctual: text(
			'Please arrive at your scheduled time. You can view available appointments before changing your appointment. Before you check in, sign in and choose Cancel Registration on your confirmation page if that option is available. Canceling releases your appointment.',
			'Por favor, llega a la hora de tu cita. Puedes ver las citas disponibles antes de cambiar tu cita. Antes de registrarte al llegar al evento, inicia sesión y selecciona Cancelar registro en la página de confirmación si la opción está disponible. Al cancelar, liberas tu cita.',
		),
		alternate: text(
			'If another adult shops for your family, they must bring your QR code, their own photo ID, and proof of each child’s age.',
			'Si otro adulto hace las compras para tu familia, debe traer tu código QR, su propia identificación con foto y un comprobante de la edad de cada niño.',
		),
		account: text(
			'Your username is the email address this message was sent to. We do not have access to your password.',
			'Tu nombre de usuario es la dirección de correo electrónico a la que se envió este mensaje. No tenemos acceso a tu contraseña.',
		),
		transit: text('Plan your trip with RTD', 'Planifica tu viaje con RTD'),
		manage: text('View or change registration', 'Ver o cambiar mi inscripción'),
		register: text('Register again', 'Inscribirme de nuevo'),
		again: text(
			'If you would still like to attend, sign in and complete a new registration. You’ll receive a new ticket after registering.',
			'Si todavía deseas asistir, inicia sesión y completa una nueva inscripción. Recibirás un nuevo boleto después de inscribirte.',
		),
		venue: text('Shop Venue', 'Lugar de la tienda'),
		directions: text(
			'At the corner of Brighton Blvd and 35th Street. Parking is free on the south side of the building.',
			'En la esquina de Brighton Blvd y 35th Street. El estacionamiento es gratuito en el lado sur del edificio.',
		),
		opening: text('Please arrive at your scheduled appointment time.', 'Llega a la hora de tu cita programada.'),
		map: text('View Shop Venue on map', 'Ver el lugar de la tienda en el mapa'),
		faq: text('What to expect', 'Qué puedes esperar'),
		help: text('A question before your visit?', '¿Tienes alguna pregunta?'),
		helpText: text(
			'Our FAQs cover what to bring and how the Shop works. You can also contact us on Facebook.',
			'En las preguntas frecuentes encontrarás qué traer y cómo funciona la tienda. También puedes contactarnos por Facebook.',
		),
		faqButton: text('Read the FAQs', 'Leer las preguntas frecuentes'),
		contact: text('Contact us on Facebook', 'Contactarnos por Facebook'),
		closing: text('With warm wishes,', 'Con nuestros mejores deseos,'),
		team: text('Your Denver Santa Claus Shop volunteers', 'El equipo de voluntarios de Denver Santa Claus Shop'),
		footer: text(
			'A little kindness. A little wonder. A season to remember.',
			'Un poco de cariño. Un poco de ilusión. Una Navidad para recordar.',
		),
		site: text('Our website', 'Nuestro sitio web'),
	};
}

const button = (label, url) =>
	`<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#155344" style="border-radius:8px;text-align:center;mso-padding-alt:16px 24px"><a href="${url}" style="display:inline-block;padding:16px 24px;border:1px solid #155344;border-radius:8px;color:#ffffff;font-size:16px;font-weight:bold;text-decoration:none;line-height:1.4">${label}</a></td></tr></table>`;
const heading = (text) =>
	`<h2 style="margin:0 0 14px;color:#155344;font-size:24px;line-height:1.25;font-family:Georgia,'Times New Roman',serif">${text}</h2>`;
const paragraph = (text) =>
	`<p style="margin:0 0 18px;font-size:16px;line-height:1.7">${text}</p>`;

function writeStarter(output, details, samples, indent = 2) {
	const template = {
		...details,
		seasonalReviewRequired: true,
		seasonalDetailsReviewed: false,
		fieldMappings: Object.entries(samples).map(([name, sampleValue]) => ({ name, mapping: name, sampleValue })),
	};
	const data = JSON.stringify({ format: 'santashop-email-template', version: 1, template }, null, indent);
	writeFileSync(new URL(template.key + '.json', output), data + '\n');
}

export async function generateStarters({ output = directory, waitingListOnly = false } = {}) {
	mkdirSync(output, { recursive: true });
	const editions = ['en', 'es'].map((language) => ({ language, copy: seasonalCopy(language) }));
	for (const { language, copy } of editions) writeWaitingList(output, language, copy);
	if (waitingListOnly) return;

	const require = createRequire(new URL('../santashop-functions/package.json', import.meta.url));
	const previewQr = await require('qrcode').toDataURL('PREVIEW-ONLY-JOY26ABC', { width: 432, margin: 4 });
	for (const { language, copy } of editions) {
		for (const kind of ['confirmation', 'reminder', 'cancellation']) {
			writeRegistration(output, language, copy, kind, previewQr);
		}
	}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await generateStarters();

function writeRegistration(output, language, c, kind, previewQr) {
	const faq = `${website}${language === 'es' ? 'faq-espanol' : 'faq-english'}/`;
	const copy = c[kind];
	const cancelled = kind === 'cancellation';
	const deliveryProfile =
		kind === 'reminder' ? 'event-reminder' : `registration-${kind}`;
	const key = `${deliveryProfile}-2026-${language}`;
	const samples = {
		firstName: language === 'es' ? 'María' : 'Jordan',
		eventName: '2026 Denver Santa Claus Shop',
		dateTime: language === 'es' ? 'sábado, 12 de diciembre, 11:00 a. m.' : 'Saturday, December 12 at 11:00 AM',
		...(cancelled ? {} : { qrCodeUrl: previewQr, code: 'JOY26ABC' }),
		registrationUrl: 'https://register.denversantaclausshop.org/',
	};
	const ticket = cancelled
		? ''
		: `<tr><td align="center" style="padding:28px 24px;background:#ffffff;border-bottom:2px dashed #ddccb3">${heading(c.ticket)}${paragraph(c.ticketHelp)}<img src="{{qrCodeUrl}}" width="432" height="432" alt="${c.qrAlt}" style="display:block;width:100%;height:auto;max-width:432px;margin:20px auto;background:#fff;color:#243c34;font-size:14px"><p style="font-size:11px;letter-spacing:2px;margin:12px 0 8px;color:#53645d">${c.code}</p><p style="margin:0;color:#8e233c;font:700 28px/1.4 'Courier New',monospace;letter-spacing:3px">{{code}}</p></td></tr>`;
	const body = cancelled
		? `${paragraph(c.again)}${paragraph(c.account)}${button(c.register, app)}`
		: `${heading(c.bring)}<ol style="padding-left:24px;margin:0 0 24px;font-size:16px;line-height:1.9">${c.items.map((item) => `<li>${item}</li>`).join('')}</ol>${paragraph(c.alternate)}${paragraph(c.punctual)}${paragraph(c.account)}${button(c.manage, app)}`;
	const venue = cancelled
		? ''
		: `<tr><td class="pad" style="padding:28px 36px;background:#f6f0e6">${heading(c.venue)}${paragraph(address)}${paragraph(c.directions)}${paragraph(c.dates + ' ' + c.opening)}<a href="${map}" style="color:#155344;font-weight:bold;line-height:1.6">${c.map}</a><br><a href="https://www.rtd-denver.com/" style="color:#155344;font-weight:bold;line-height:1.6">${c.transit}</a></td></tr>`;
	const html = `<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${copy.subject}</title>
<style>@media only screen and (max-width:620px){.shell{width:100%!important}.pad{padding-left:22px!important;padding-right:22px!important}.hero-title{font-size:32px!important} }</style></head>
<body style="margin:0;padding:0;background:#eee8de;color:#243c34;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${copy.preview}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eee8de"><tr><td align="center" style="padding:24px 8px">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table role="presentation" class="shell" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#fffcf6">
<tr><td align="center" bgcolor="#ffffff" style="padding:26px 22px;border-top:6px solid #bd954a;background:#ffffff"><a href="${website}" style="display:inline-block"><img src="${logo}" width="250" alt="${language === 'es' ? 'Denver Santa Claus Shop, al servicio de los niños desde 1931' : 'Denver Santa Claus Shop, serving children since 1931'}" style="display:block;width:250px;max-width:100%;height:auto;border:0;margin:0 auto 14px"></a><p style="margin:0 0 12px;color:#8e233c;font:bold italic 20px/1.4 Georgia,serif">${c.mission.replaceAll('&', '&amp;')}</p><p style="margin:0;font-size:11px;letter-spacing:1.5px;color:#53645d">${c.tradition} · 2026</p></td></tr>
<tr><td class="pad" bgcolor="#8e233c" style="padding:36px;color:#fff"><p aria-hidden="true" style="color:#edd49e;font-size:18px;letter-spacing:12px;margin:0 0 22px">✦ &nbsp; ✦ &nbsp; ✦</p><h1 class="hero-title" style="margin:0 0 24px;font:400 38px/1.15 Georgia,'Times New Roman',serif;color:#fff">${copy.title}</h1><p style="margin:0 0 12px;font-size:17px;font-weight:bold">${c.greeting}</p>${paragraph(copy.intro)}</td></tr>
<tr><td class="pad" style="padding:28px 36px;background:#155344;color:#fff"><p style="font-size:11px;font-weight:bold;letter-spacing:2px;color:#edd49e;margin:0 0 10px">${cancelled ? c.previous : c.appointment}</p><p style="font-size:23px;line-height:1.4;margin:0 0 10px;font-weight:bold">{{dateTime}}</p><p style="font-size:13px;margin:0;color:#fff">${c.timezone}</p></td></tr>
${ticket}<tr><td class="pad" style="padding:32px 36px">${body}</td></tr>${venue}
<tr><td class="pad" style="padding:30px 36px">${heading(c.help)}${paragraph(c.helpText)}<p style="font-size:15px;line-height:2;margin:0"><a href="${faq}" style="color:#8e233c;font-weight:bold">${c.faqButton}</a><br><a href="${facebook}" style="color:#155344">${c.contact}</a></p><p style="margin:28px 0 0;line-height:1.7;font-size:15px">${c.closing}<br><strong>${c.team}</strong></p></td></tr>
<tr><td align="center" style="padding:24px;border-top:1px solid #ddccb3;color:#53645d;font-size:12px;line-height:1.8"><p style="margin:0 0 12px;font:italic 16px/1.6 Georgia,'Times New Roman',serif;color:#8e233c">${c.footer}</p><a href="${website}" style="color:#155344">${c.site}</a><br>Denver Santa Claus Shop · 2026</td></tr>
</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
	const textPart = [
		c.greeting,
		copy.intro,
		`${cancelled ? c.previous : c.appointment}\n{{dateTime}}\n${c.timezone}`,
		cancelled
			? c.again
			: `${c.ticket}\n${c.code}: {{code}}\n{{qrCodeUrl}}\n\n${c.bring}\n${c.items.map((item) => '- ' + item).join('\n')}\n\n${c.alternate}\n\n${c.punctual}`,
		c.account,
		`${cancelled ? c.register : c.manage}: ${app}`,
		...(cancelled
			? []
			: [
					address,
					c.directions,
					c.dates + ' ' + c.opening,
					c.map + ': ' + map,
					c.transit + ': https://www.rtd-denver.com/',
				]),
		c.faqButton + ': ' + faq,
		c.contact + ': ' + facebook,
		c.closing + '\n' + c.team,
		c.mission,
	].join('\n\n');
	writeStarter(output, {
		key,
		deliveryProfile,
		language,
		displayName: `2026 ${kind} · ${language === 'es' ? 'Español' : 'English'}`,
		awsTemplateName: `dscs-${key}`,
		description:
			'2026 starter with confirmed shop dates, address, and directions.',
		notes: 'Venue and dates confirmed for 2026. Appointment preview is fictional.',
		subjectPart: copy.subject,
		html,
		textPart,
	}, samples);
}

function writeWaitingList(output, language, c) {
	const copy = c.waitingList;
	const key = 'waiting-list-capacity-2026-' + language;
	const dates = c.dates + ' ' + copy.booking;
	const venue = address + '. ' + c.directions;
	const html = `<!DOCTYPE html><html lang="${language}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${copy.title}</title></head>
<body style="margin:0;padding:0;background:#f5f0e8;color:#263d35;font-family:Arial,Helvetica,sans-serif;word-wrap:break-word">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f0e8"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#fff;border-radius:20px;overflow:hidden">
<tr><td align="center" style="padding:28px;background:#173e32"><img src="${logo}" width="190" alt="Denver Santa Claus Shop" style="display:block;max-width:100%;height:auto;color:white"><p style="margin:20px 0 0;color:#fff;font-size:16px;font-weight:bold">Denver Santa Claus Shop</p></td></tr>
<tr><td style="padding:32px 28px"><h1 style="margin:0 0 24px;color:#a82b32;font-size:30px;line-height:1.2">${copy.title}</h1><p style="font-size:18px;line-height:1.6">${c.greeting}</p><p style="font-size:18px;line-height:1.6">${copy.intro}</p><p style="font-size:16px;line-height:1.6">${dates}</p><p style="font-size:16px;line-height:1.6">${venue}</p><p style="font-size:16px;line-height:1.6"><a href="https://www.rtd-denver.com/" style="color:#173e32">${c.transit}</a></p><p style="font-size:16px;line-height:1.6">${c.account}</p>
<table role="presentation" cellspacing="0" cellpadding="0" style="margin:28px 0"><tr><td style="background:#a82b32;border-radius:8px;text-align:center"><a href="{{registrationUrl}}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:17px 24px;color:#fff;text-decoration:none;font-size:18px;font-weight:bold">${copy.button}</a></td></tr></table>
<p style="padding:18px;background:#f7f0de;border-left:4px solid #c09a39;font-size:17px;line-height:1.5">${copy.notice}</p><p style="font-size:16px;line-height:1.6">${copy.team}</p></td></tr>
<tr><td style="padding:24px 28px;background:#edf2ed;font-size:14px;line-height:1.6"><p><a href="${copy.faqUrl}" target="_blank" rel="noopener noreferrer" style="color:#173e32;text-decoration:underline">${copy.faq}</a></p><p>${copy.footer}</p><a href="{{waitingListUrl}}" target="_blank" rel="noopener noreferrer" style="color:#173e32;text-decoration:underline">${copy.manage}</a></td></tr></table></td></tr></table></body></html>`;
	const samples = {
		firstName: language === 'es' ? 'María' : 'Alex',
		registrationUrl:
			'https://register.denversantaclausshop.org/pre-registration/overview',
		waitingListUrl:
			'https://register.denversantaclausshop.org/?mode=sign-in&waitingList=manage',
	};
	writeStarter(output, {
		key,
		deliveryProfile: 'waiting-list-capacity',
		displayName: `Waiting list capacity · ${language === 'es' ? 'Español' : 'English'}`,
		language,
		awsTemplateName: key,
		subjectPart: copy.title,
		html,
		textPart: `${c.greeting}\n\n${copy.intro}\n\n${dates}\n\n${venue}\n\n${c.transit}: https://www.rtd-denver.com/\n\n${c.account}\n\n${copy.button}: {{registrationUrl}}\n\n${copy.notice}\n\n${copy.team}\n\n${copy.faq}: ${copy.faqUrl}\n\n${copy.footer}\n${copy.manage}: {{waitingListUrl}}`,
	}, samples, '\t');
}

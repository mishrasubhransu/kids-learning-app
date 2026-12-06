// Spanish category intro lines — same keys and line COUNT as data/intros.js
// so clip indexes stay aligned (clips at es/intros/<key>/<i> in the voice
// bucket). [tags] are performance hints for Gemini TTS; stripAudioTags()
// removes them for screen text and the TTS fallback.
export default {
  generic: '¡Vamos a aprender sobre {title}!',
  'concepts-animals': [
    '¡Vamos a aprender sobre los animales!',
    '[gasps] ¿Quién se esconde en la selva? ¡Vamos a ver!',
    '¡Es hora de conocer animales increíbles!',
  ],
  'concepts-birds': [
    '¡Vamos a aprender sobre los pájaros!',
    '¡Pío pío! ¿Quién anda por el cielo?',
    '¡Mira arriba! ¡Es hora de los pájaros!',
  ],
  'concepts-food': [
    '¡Vamos a aprender sobre la comida!',
    '¡Ñam ñam! ¿Qué comemos hoy?',
    '¿Tienes hambre? ¡Mira cuánta comida!',
  ],
  'concepts-transportation': [
    '¡Vamos a aprender sobre el transporte!',
    '¡Run run! ¡Mira cómo nos movemos!',
    '¡Aviones, trenes y carros! ¡Vamos!',
  ],
  'concepts-profession': [
    '¡Vamos a aprender sobre las profesiones!',
    '¿Qué quieres ser de grande? ¡Vamos a ver!',
    '¡Conozcamos a la gente en su trabajo!',
  ],
  'concepts-fruits': [
    '¡Vamos a aprender sobre las frutas!',
    '¡Dulces y jugosas! ¡Es hora de las frutas!',
    '[gasps] ¡Mira todas estas frutas ricas!',
  ],
  'concepts-vegetables': [
    '¡Vamos a aprender sobre las verduras!',
    '¡Cronch cronch! ¡Conozcamos las verduras!',
    '¿Qué crece en el huerto? ¡Vamos a ver!',
  ],
  'concepts-tools': [
    '¡Vamos a aprender sobre las herramientas!',
    '¡A construir! ¡Mira estas herramientas!',
    '¡Toc toc toc! ¿Qué arreglamos hoy?',
  ],
  'concepts-bodyparts': [
    '¡Vamos a aprender las partes del cuerpo!',
    '¡Cabeza, hombros, rodillas y pies! ¡Vamos!',
    '¡Veamos qué puede hacer tu cuerpo!',
  ],
  'concepts-household': [
    '¡Vamos a aprender las cosas de la casa!',
    '¿Qué hay dentro de la casa? ¡Mira!',
    '¡Exploremos nuestra casa!',
  ],
  'concepts-sea-creatures': [
    '¡Vamos a bucear bajo el mar!',
    '¡Splash! ¡Conozcamos los animales del mar!',
    '[gasps] ¿Qué nada allá abajo? ¡Vamos a ver!',
  ],
  'concepts-traffic': [
    '¡Vamos a aprender sobre el tráfico!',
    '¡Luz roja, luz verde! ¡Vamos!',
    '¡Bip bip! ¡Miremos la calle!',
  ],
  'concepts-emotions': [
    '¡Vamos a aprender sobre los sentimientos!',
    '¡Feliz, triste, gracioso! ¡Hablemos de sentimientos!',
    '¿Cómo te sientes hoy? ¡Vamos a ver!',
  ],
  'concepts-nature': [
    '¡Vamos a explorar la naturaleza!',
    '¡Nos vamos de aventura por la naturaleza!',
    '[gasps] ¡Mira qué hermosa es la naturaleza!',
  ],
  'concepts-bugs': [
    '¡Vamos a ver los bichos y los insectos!',
    '¡Bichitos, aquí vamos!',
    '[gasps] ¿Qué es ese zumbido? ¡Vamos a ver!',
  ],
  'concepts-space': [
    '¡Tres, dos, uno! ¡Despegamos al espacio!',
    '¡Vamos zumbando al espacio!',
    '¡Vamos a aprender sobre el espacio!',
  ],
  'concepts-actions': [
    '¡Vamos a aprender algunas acciones!',
    '¡Corre, salta, baila! ¡A moverse!',
    '¡A menearse! ¡Aprendamos acciones!',
  ],
  'concepts-weather': [
    '¡Vamos a mirar el clima!',
    '¿Sol, lluvia o nieve? ¿Cómo está el día hoy?',
    '[gasps] ¡Mira el cielo! ¿Qué hace el clima?',
  ],
  'concepts-construction': [
    '¡Conozcamos los vehículos de construcción!',
    '¡Bip bip! ¡Máquinas grandes trabajando!',
    '¡Excavadoras y grúas! ¡Construyamos algo grande!',
  ],
  'concepts-gadgets': [
    '¡Vamos a aprender sobre los aparatos!',
    '¡Bip bup! ¡Es hora de los aparatos!',
    '¿Qué hace este botón? [laughs] ¡Vamos a ver!',
  ],
  'concepts-outside': [
    '¡Vamos afuera!',
    '¡Cuántas cosas hay en nuestra calle!',
    '[gasps] ¡Mira alrededor! ¿Qué vemos afuera?',
  ],
  'concepts-prepositions': [
    '¡Vamos a aprender dónde están las cosas!',
    '¡Adentro, afuera, encima, debajo! ¡A jugar!',
    '[gasps] ¿Dónde se esconde el gatito? ¡Vamos a ver!',
  ],
  'concepts-routine': [
    '¡Vamos a ver qué hacemos todo el día!',
    '¡Buenos días! ¡Arriba, arriba!',
    '[gasps] De despertarse hasta dormir — ¡qué día tan ocupado!',
  ],
  'concepts-leisure': [
    '¡A jugar! ¿Qué hacen los niños para divertirse?',
    '[gasps] Nieve, arena y sol — ¡a divertirnos!',
    '¡Patinar, chapotear y pasear — vamos!',
  ],
  'concepts-buildings': [
    '¡Vamos a ver edificios!',
    'Grandes y pequeños — ¡cuántos edificios!',
    '[gasps] ¿Quién trabaja aquí? ¡Vamos a ver!',
  ],
  'concepts-garden': [
    '¡Vamos al jardín!',
    '¡Brrrum! ¡Las máquinas del jardín están trabajando!',
    '[gasps] Rastrillos, mangueras y podadoras — ¡vamos a ver!',
  ],
  'concepts-monuments': [
    '¡Vamos a visitar lugares famosos del mundo!',
    '[gasps] Torres, templos y pirámides — ¡cuántas maravillas!',
    '¡Prepara la maleta — vamos a ver el mundo!',
  ],
  'concepts-materials': [
    '¿De qué está hecho? ¡Vamos a ver!',
    '[gasps] Brillante, suave, duro y elástico — ¡cuántos materiales!',
    'Mira y toca — ¡madera, vidrio, goma y más!',
  ],
  'concepts-sports': [
    '¡A jugar! ¡Vamos a conocer los deportes!',
    '[gasps] Bates, pelotas y raquetas — ¡cuántos juegos!',
    'Patea, golpea, lanza — ¡preparados, listos, ya!',
  ],
  'science-body': [
    '¡Vamos a mirar dentro de tu cuerpo!',
    '[gasps] Huesos, sangre y cerebro — ¡qué cuerpo tan ocupado!',
    'Tu cuerpo es increíble — ¡veamos cómo funciona!',
  ],
  addition: [
    '¡Vamos a sumar!',
    '[gasps] ¿Cuántos hay en total? ¡Vamos a contar!',
    'Uno más uno — ¡vamos a aprender a sumar!',
  ],
  opposites: [
    '¡Vamos a aprender los opuestos!',
    '¡Grande y pequeño, arriba y abajo! ¡Juguemos con los opuestos!',
    '¡Busquemos cosas opuestas!',
  ],
};

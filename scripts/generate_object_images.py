#!/usr/bin/env python3
"""
Generate photorealistic images for the Kids Learning App.

Uses Google Gemini image generation with a consistent photorealistic style.
Images are saved to public/<output_dir>/<name>.webp

Usage:
    # Generate all images
    python scripts/generate_object_images.py

    # Generate a specific category
    python scripts/generate_object_images.py --category animals
    python scripts/generate_object_images.py --category emotions
    python scripts/generate_object_images.py --category opposites

    # Generate a specific item
    python scripts/generate_object_images.py --category animals --item lion

    # Force regenerate (overwrite existing)
    python scripts/generate_object_images.py --force
"""

import os
import sys
import base64
import argparse
import time
from google import genai
from google.genai import types
from PIL import Image
from io import BytesIO

# Built on first Gemini use, so OpenAI-only runs don't need a Gemini key.
_gemini_client = None


def get_gemini_client():
    global _gemini_client
    if _gemini_client is None:
        _gemini_client = genai.Client(
            api_key=os.environ.get("GOOGLE_API_KEY") or os.environ.get("GEMINI_API_KEY")
        )
    return _gemini_client

MODEL = "gemini-3-pro-image-preview"
#MODEL = "gemini-3.1-flash-image-preview"  # cheaper

OPENAI_MODEL = "gpt-image-2"

_openai_client = None


def get_openai_client():
    global _openai_client
    if _openai_client is None:
        from openai import OpenAI
        _openai_client = OpenAI()
    return _openai_client

# Category-specific style prompts for consistent, high-quality output
STYLE_PROMPTS = {
    "animals": (
        "A beautiful, high-quality photograph of {subject}. "
        "Photorealistic with vivid natural colors, soft studio-like lighting, "
        "and a clean, slightly blurred pastel background. Centered and clearly visible. "
        "Captured as if by a professional wildlife photographer. "
        "Sharp focus on the subject, shallow depth of field. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "birds": (
        "A beautiful, high-quality photograph of {subject}. "
        "Photorealistic with vivid natural colors, soft natural lighting, "
        "and a clean, slightly blurred natural background. Centered and clearly visible. "
        "Captured as if by a professional wildlife photographer. "
        "Sharp focus on the subject, shallow depth of field. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "food": (
        "A beautiful, high-quality food photograph of {subject}. "
        "Photorealistic with vivid appetizing colors, warm studio lighting, "
        "and a clean, slightly blurred background. Centered and clearly visible. "
        "Professional food photography style, appetizing presentation. "
        "Sharp focus on the food, shallow depth of field. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "indian-food": (
        "A beautiful, high-quality food photograph of {subject}. "
        "Photorealistic with vivid appetizing colors, warm studio lighting, "
        "and a clean, slightly blurred background. Centered and clearly visible. "
        "Authentic Indian home-style presentation, professional food "
        "photography, appetizing. Sharp focus on the food, shallow depth of "
        "field. No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "transportation": (
        "A beautiful, high-quality photograph of {subject}. "
        "Photorealistic with vivid colors, natural outdoor lighting, "
        "and a clean, slightly blurred background. Centered and clearly visible. "
        "Captured as if by a professional product photographer. "
        "Sharp focus on the subject, shallow depth of field. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "profession": (
        "A beautiful, high-quality photograph of {subject}. "
        "Photorealistic with natural colors, professional cinematic lighting. "
        "The scene should clearly convey the profession with appropriate setting and props. "
        "Sharp focus, cinematic quality, warm and inviting mood. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "fruits": (
        "A beautiful, high-quality photograph of {subject}. "
        "Photorealistic with vivid natural colors, soft studio lighting, "
        "and a clean, slightly blurred white or pastel background. Centered and clearly visible. "
        "Professional food photography style, fresh and appetizing appearance. "
        "Sharp focus on the fruit, shallow depth of field. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "vegetables": (
        "A beautiful, high-quality photograph of {subject}. "
        "Photorealistic with vivid natural colors, soft studio lighting, "
        "and a clean, slightly blurred white or pastel background. Centered and clearly visible. "
        "Professional food photography style, fresh and appetizing appearance. "
        "Sharp focus on the vegetable, shallow depth of field. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "tools": (
        "A beautiful, high-quality photograph of {subject}. "
        "Photorealistic with vivid colors, soft studio lighting, "
        "and a clean, slightly blurred white or light grey background. Centered and clearly visible. "
        "Professional product photography style, clean and well-lit. "
        "Sharp focus on the tool, shallow depth of field. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "bodyparts": (
        "A high-quality, photorealistic photograph focusing on {subject}. "
        "Sharp focus on the body part with a very shallow depth of field, "
        "blurring everything else in the background. "
        "Soft natural lighting, warm tones, clean and simple composition. "
        "Professional portrait/medical photography style. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "emotions": (
        "A cute, child-friendly cartoon illustration of a child showing the emotion: {subject}. "
        "Simple, colorful cartoon style with expressive face, bright cheerful colors, "
        "and a plain soft pastel background. The emotion should be immediately obvious "
        "from the facial expression and body language. "
        "Friendly and approachable style suitable for toddlers. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "emotions-real": (
        "A warm, high-quality photograph of {subject}. "
        "Photorealistic with natural skin tones and soft flattering lighting, "
        "bright and friendly mood suitable for a toddler learning app. "
        "The emotion must be instantly readable from the person's facial expression "
        "and body language, with the face clearly visible and prominent. "
        "Gentle, non-frightening tone even for negative emotions. "
        "Sharp focus on the person, softly blurred background. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "opposites": (
        "A delightful 3D-rendered cartoon illustration of {subject}. "
        "Rounded, chunky, toy-like shapes with bright saturated colors and soft cheerful lighting, "
        "like a still from a modern animated children's film. "
        "One single clear idea, centered, on a simple pastel backdrop with no clutter. "
        "No text, no letters, no numbers, no watermarks. Square 1:1 composition."
    ),
    "opposites-scenes": (
        "A delightful 3D-rendered cartoon illustration showing {subject}. "
        "Rounded, chunky, toy-like shapes with bright saturated colors and soft cheerful lighting, "
        "like a still from a modern animated children's film. "
        "The two contrasting things are equally prominent and instantly easy to tell apart at a glance. "
        "Simple pastel backdrop with no clutter. "
        "No text, no letters, no numbers, no watermarks. Square 1:1 composition."
    ),
    "letter-sounds": (
        "A delightful 3D-rendered cartoon illustration of {subject}. "
        "Rounded, chunky, toy-like shapes with bright saturated colors and soft cheerful lighting, "
        "like a still from a modern animated children's film. "
        "One single clear idea, centered, on a simple pastel backdrop with no clutter. "
        "No text, no letters, no numbers, no watermarks. Square 1:1 composition."
    ),
    "phonics-words": (
        "A delightful 3D-rendered cartoon illustration of {subject}. "
        "Rounded, chunky, toy-like shapes with bright saturated colors and soft cheerful lighting, "
        "like a still from a modern animated children's film. "
        "One single clear idea, centered, on a simple pastel backdrop with no clutter. "
        "No text, no letters, no numbers, no watermarks. Square 1:1 composition."
    ),
    "household": (
        "A beautiful, high-quality photograph of {subject}. "
        "Photorealistic with vivid natural colors, soft studio lighting, "
        "and a clean, slightly blurred white or light grey background. Centered and clearly visible. "
        "Professional product photography style, clean and well-lit. "
        "Sharp focus on the object, shallow depth of field. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "sea-creatures": (
        "A beautiful, high-quality underwater photograph of {subject}. "
        "Photorealistic with vivid natural colors, soft underwater lighting filtering down from the surface, "
        "and a clean, slightly blurred ocean blue background. Centered and clearly visible. "
        "Captured as if by a professional underwater wildlife photographer. "
        "Sharp focus on the subject, shallow depth of field. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "nature": (
        "A breathtaking, high-quality landscape photograph of {subject}. "
        "Photorealistic with vivid natural colors and beautiful natural light. "
        "The subject is instantly recognizable at a glance and dominates the frame, "
        "with a simple, uncluttered composition. "
        "Captured as if by a professional landscape photographer. "
        "No people, no animals, no text, no labels, no watermarks. Square 1:1 composition."
    ),
    "bugs": (
        "A beautiful, high-quality macro photograph of {subject}. "
        "Photorealistic with vivid natural colors, soft natural lighting, "
        "and a clean, slightly blurred green natural background. Centered and clearly visible. "
        "Captured as if by a professional macro wildlife photographer. "
        "Friendly and non-frightening appearance suitable for a toddler learning app. "
        "Sharp focus on the subject, shallow depth of field. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "space": (
        "A stunning, high-quality astronomy photograph of {subject}. "
        "Photorealistic in the style of real NASA telescope and spacecraft imagery, "
        "sharp detail against the deep black of space with faint stars. "
        "The subject is centered, large in the frame, and instantly recognizable. "
        "Scientifically accurate colors and surface features. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    "traffic": (
        "A beautiful, high-quality photograph of {subject}. "
        "Photorealistic with vivid colors and bright natural outdoor daylight, "
        "and a clean, slightly blurred street background. Centered and clearly visible. "
        "Professional photography, sharp focus on the subject, shallow depth of field. "
        "Any standard wording or symbols that belong on the sign or signal should be "
        "accurate, correctly spelled, and clearly legible. "
        "No extra labels, no captions, no watermarks. Square 1:1 composition."
    ),
    "weather": (
        "A breathtaking, high-quality photograph of a landscape in {subject} weather. "
        "Photorealistic, and the weather condition is the unmistakable star of the "
        "picture — obvious at a single glance to a two-year-old. "
        "Simple, uncluttered composition with vivid natural colors. "
        "Captured as if by a professional landscape photographer. "
        "Friendly and non-frightening mood suitable for a toddler learning app. "
        "No people, no text, no labels, no watermarks. Square 1:1 composition."
    ),
    "construction": (
        "A beautiful, high-quality photograph of {subject} at a tidy construction site. "
        "Photorealistic with vivid colors and bright natural outdoor daylight, "
        "and a clean, slightly blurred construction-site background. "
        "The vehicle is centered, fills most of the frame, and is clearly visible from "
        "a three-quarter view so its working parts are easy to recognize. "
        "Captured as if by a professional vehicle photographer. "
        "Sharp focus on the vehicle, shallow depth of field. "
        "No people in the foreground, no text, no labels, no watermarks. Square 1:1 composition."
    ),
    "gadgets": (
        "A beautiful, high-quality photograph of {subject}. "
        "Photorealistic with vivid colors, soft studio lighting, "
        "and a clean, slightly blurred white or light grey background. Centered and clearly visible. "
        "Professional product photography style, clean and well-lit. "
        "Sharp focus on the gadget, shallow depth of field. "
        "No brand logos, no text, no labels, no watermarks. Square 1:1 composition."
    ),
    "outside": (
        "A beautiful, high-quality photograph of {subject}. "
        "Photorealistic with vivid colors and bright, cheerful natural daylight. "
        "The subject is instantly recognizable at a glance and dominates the frame, "
        "with a simple, uncluttered composition. "
        "Captured as if by a professional photographer on a pleasant sunny day. "
        "Sharp focus on the subject, shallow depth of field. "
        "No text, no labels, no watermarks. Square 1:1 composition."
    ),
    # Every prepositions image reuses the SAME kitten + cardboard box pair so
    # only the position changes between pictures (same-subject contrast).
    "prepositions": (
        "A delightful 3D-rendered cartoon illustration of {subject}. "
        "The kitten is always the same character: a chubby fluffy ginger kitten "
        "with big friendly eyes; the box is always the same plain brown cardboard box. "
        "Rounded, chunky, toy-like shapes with bright saturated colors and soft cheerful lighting, "
        "like a still from a modern animated children's film. "
        "The spatial position must be instantly obvious at a single glance to a two-year-old. "
        "One single clear idea, centered, on a simple pastel backdrop with no clutter. "
        "No text, no letters, no numbers, no watermarks. Square 1:1 composition."
    ),
    # Leisure: real kids doing the activity, the activity's gear and setting
    # obvious at a glance; helmets/pads wherever the real sport calls for them.
    "leisure": (
        "A bright, joyful, high-quality photograph of {subject}. "
        "Photorealistic with vivid natural colors and cheerful natural daylight. "
        "The activity is instantly recognizable at a single glance to a two-year-old: "
        "the child's whole body and the activity's equipment are fully visible and "
        "dominate the frame, with the setting clear but uncluttered. "
        "Safe and happy mood, proper safety gear where the activity needs it. "
        "Captured as if by a professional sports and family photographer. "
        "No text, no labels, no logos, no watermarks. Square 1:1 composition."
    ),
    "buildings": (
        "A beautiful, high-quality architectural photograph of {subject}. "
        "Photorealistic with vivid colors and bright, cheerful light; unless the scene says "
        "otherwise, it is seen from the outside in natural daylight under a blue sky. "
        "The building is the clear hero of the picture and instantly recognizable at a glance "
        "from its shape and the things around it. People, vehicles and activity are small, "
        "natural and secondary, bringing the scene to life without crowding it. "
        "Captured as if by a professional architecture photographer. "
        "No readable words, no signs with lettering, no logos, no watermarks. Square 1:1 composition."
    ),
    "garden": (
        "A beautiful, high-quality photograph of {subject}. "
        "Photorealistic with vivid colors and bright, cheerful natural daylight "
        "in a tidy green backyard garden. The object is centered, fills most of the "
        "frame, and is instantly recognizable at a glance. "
        "Captured as if by a professional product photographer, sharp focus on the object, "
        "softly blurred garden background. "
        "No brand logos, no text, no labels, no watermarks. Square 1:1 composition."
    ),
    # Materials (concepts/materials): the lesson is WHAT IT'S MADE OF, so the
    # texture is the hero — grain, shine, weave, gloss — on a plain backdrop
    # that is not itself a competing material.
    "materials": (
        "A beautiful, high-quality close-up photograph of {subject}. "
        "Photorealistic, bright soft natural light. The material's surface is the star: "
        "its texture, grain, shine or weave is crisp and easy to see. "
        "The object is centered, fills most of the frame, and is instantly recognizable at a glance. "
        "Plain, softly blurred neutral background with nothing else in the picture. "
        "No brand logos, no text, no labels, no watermarks. Square 1:1 composition."
    ),
    # Sports (concepts/sports): a toddler must tell the games apart at a
    # glance, so every shot keeps the sport's signature thing in view — the
    # ball, bat, racket, net, hoop or goal — and never crowds the frame.
    "sports": (
        "A beautiful, high-quality photograph of {subject}. "
        "Photorealistic sports photography, bright natural light, sharp focus, vivid colors. "
        "The sport is instantly recognizable at a glance: its ball and equipment are clearly visible "
        "and not hidden behind players. Uncluttered frame with a softly blurred background. "
        "Plain uniforms with no brand logos, no team names, no writing; no text, no scoreboards, "
        "no labels, no watermarks anywhere. Square 1:1 composition."
    ),
    # Sports venues (4th look, same public/concepts/sports folder): pulled
    # way back so the child sees WHERE the game happens — the whole field,
    # court, hall or course and its surroundings, a game going on in it.
    "sports-venue": (
        "A beautiful, high-quality wide-angle photograph of {subject}. "
        "Photorealistic, bright natural light, vivid colors. Zoomed far out: the whole playing area "
        "and its surroundings fill the frame, so it is instantly clear where this sport is played. "
        "Players are small but visible, in the middle of a game. "
        "No brand logos, no advertising boards with writing, no team names, no text, no scoreboards "
        "with writing, no labels, no watermarks anywhere. Square 1:1 composition."
    ),
    # My Day / daily routine (concepts/routine): ONE recurring family — the
    # same toddler boy and the same dad — so the only thing changing between
    # pictures is the moment of the day (same-subject storytelling, like the
    # prepositions kitten). Cartoon realism, not the chunky toy look.
    "routine": (
        "A warm cartoon-realism 3D-rendered illustration, like a still from a modern "
        "Pixar-style animated feature film: realistic lighting and soft skin and fabric "
        "textures with gently stylized proportions and big expressive eyes. "
        "The boy is ALWAYS the same character: a cheerful two-year-old Indian toddler boy "
        "with short black hair, big brown eyes, round chubby cheeks and a light brown skin tone. "
        "His dad, whenever present, is ALWAYS the same character: a tall friendly young "
        "Indian man with short black hair, clean-shaven, warm smile, wearing a light blue "
        "shirt and dark trousers. Scene: {subject} "
        "The moment of the day must be instantly obvious at a single glance to a two-year-old, "
        "with the boy as the clear focus of the frame. Cozy, joyful, child-safe mood, "
        "uncluttered composition, soft depth of field. "
        "No text, no letters, no numbers, no logos, no watermarks. Square 1:1 composition."
    ),
}

PJ = "wearing his blue pajamas with little white stars"
DAY = "wearing a yellow t-shirt and blue shorts"

# Subject descriptions for each item — detailed enough for good image generation
ITEMS = {
    "animals": {
        "lion": "a lion standing majestically, full body visible",
        "tiger": "a Bengal tiger standing alert, full body visible",
        "dog": "a friendly golden retriever dog, full body visible",
        "cat": "a cute orange tabby cat sitting, full body visible",
        "pig": "a pink pig standing, full body visible",
        "rhino": "a rhinoceros standing, full body visible",
        "hippo": "a hippopotamus standing near water, full body visible",
        "horse": "a brown horse standing in a field, full body visible",
        "donkey": "a grey donkey standing, full body visible",
        "zebra": "a zebra standing, full body visible with distinctive stripes",
        "sheep": "a fluffy white sheep standing, full body visible",
        "goat": "a goat standing, full body visible",
        "llama": "a llama standing, full body visible",
        "camel": "a camel standing, full body visible",
        "elephant": "an elephant standing majestically, full body visible",
        "alligator": "an alligator resting on a riverbank, full body visible",
        "gorilla": "a silverback gorilla sitting, full body visible",
        "chimpanzee": "a chimpanzee sitting, full body visible",
        "orangutan": "an orangutan sitting, full body visible",
        "monkey": "an Indian rhesus macaque monkey sitting on a branch, full body visible",
        "deer": "a spotted deer standing alert, full body visible",
    },
    "birds": {
        "peacock": "a peacock with its colorful tail feathers fully displayed",
        "crow": "a black crow perched on a branch, full body visible",
        "pigeon": "a grey pigeon standing on the ground, full body visible",
        "hen": "a brown hen standing, full body visible",
        "rooster": "a colorful rooster standing with prominent red comb and tail feathers",
        "turkey": "a turkey with fanned tail feathers, full body visible",
        "parrot": "a colorful green and red macaw parrot perched on a branch",
        "sparrow": "a small brown sparrow perched on a twig, full body visible",
        "duck": "a mallard duck standing near water, full body visible",
        "swan": "a graceful white swan gliding on calm water",
        "ostrich": "an ostrich standing tall, full body visible",
        "eagle": "a bald eagle perched majestically on a branch",
        "vulture": "a vulture perched with wings slightly spread, full body visible",
    },
    # Western revamp 2026-08-18: dosa/vada live in indian-food now, kebab cut
    "food": {
        "bread": "a rustic loaf of freshly baked bread on a wooden board with two soft slices cut, golden crust",
        "sandwich": "a triangle-cut sandwich with ham, yellow cheese, lettuce and tomato visible between soft white bread slices",
        "eggs": "two sunny-side-up fried eggs with bright yellow yolks on a white plate",
        "cheese": "a wedge of yellow Swiss-style cheese with round holes on a wooden board",
        "milk": "a clear glass full of fresh white milk with a small glass jug of milk beside it",
        "pancakes": "a stack of fluffy golden pancakes topped with a melting pat of butter and dripping maple syrup",
        "pizza": "a delicious pepperoni pizza with melted cheese on a wooden board",
        "burger": "a juicy cheeseburger with lettuce, tomato, and sesame bun",
        "hot-dog": "a classic hot dog in a soft bun topped with a neat wavy line of yellow mustard, on a plain plate, simple clean background with no drinks",
        "rice": "a plate of fluffy steaming white basmati rice",
        "ice-cream": "a colorful ice cream cone with three scoops of different flavors",
        "french-fries": "a generous serving of crispy golden french fries",
        "fish": "a beautifully plated grilled fish with lemon and herbs",
        "pasta": "a plate of spaghetti pasta with rich red marinara sauce",
        "yogurt": "a bowl of creamy white yogurt with a swirl on top",
        "soup": "a bowl of hot vegetable soup with visible steam rising",
        "salad": "a colorful fresh garden salad in a bowl with green lettuce, cherry tomatoes, cucumber slices and carrot ribbons",
        "cake": "a frosted birthday cake with pink icing and colorful sprinkles on a cake stand",
        "cookies": "golden chocolate chip cookies on a plate, one cookie with a bite taken out",
        "donut": "a pink frosted ring donut covered in rainbow sprinkles on a small plate",
        "popcorn": "a classic red-and-white striped box overflowing with fluffy buttered popcorn",
    },
    # Indian Food lesson (concepts/indian-food) — dishes as the family
    # actually eats them: Odia home style where it matters (saag is simple
    # stir-fried greens, not creamy Punjabi saag; dahi machha is the light
    # yellow Odia yogurt-fish curry)
    "indian-food": {
        "dosa": "a large crispy golden-brown dosa folded on a steel plate, with small bowls of white coconut chutney and sambar beside it",
        "idli": "three soft fluffy white steamed idlis on a fresh green banana leaf with coconut chutney and sambar",
        "vada": "crispy golden medu vadas with the hole in the center clearly visible, served on a plate with coconut chutney",
        "upma": "a mound of soft yellow rava upma garnished with curry leaves, mustard seeds and cashews on a steel plate",
        "roti": "a small stack of soft round whole-wheat rotis, lightly browned with a few golden puffed spots, on a plate",
        "paratha": "a flaky golden layered triangular paratha on a plate, one piece torn to show the soft layers",
        "alu-paratha": "a golden pan-fried alu paratha cut open to show the spiced potato filling, topped with a melting pat of butter, yogurt on the side",
        "butter-chicken": "a bowl of creamy orange butter chicken curry with tender chicken pieces, a swirl of cream on top, garnished with fresh cilantro",
        "tandoori-chicken": "char-grilled bright red tandoori chicken pieces on a plate with onion rings and a lemon wedge",
        "saag": "a plate of simple home-style stir-fried green leafy saag with garlic, served beside white rice",
        "alu-gobhi-fry": "a plate of golden stir-fried alu gobhi fry — potato cubes and cauliflower florets with turmeric, garnished with cilantro",
        "fish-fry": "crispy golden pan-fried fish pieces, Indian machha bhaja style, with sliced red onions and a lemon wedge on a steel plate",
        "dahi-machha": "Odia-style dahi machha — fish pieces in a light yellow yogurt and mustard curry in a traditional bowl, garnished with a curry leaf",
        "dahi-vada": "soft white dahi vadas soaked in creamy whipped yogurt, topped with sweet tamarind chutney and a light sprinkle of spice powder",
        "gupchup": "crispy hollow round gupchup (pani puri) shells on a plate, one filled with spiced potato, next to a small bowl of tangy pani",
        "chowmein": "a plate of Indian street-style vegetable chowmein noodles tossed with colorful capsicum, carrots and cabbage",
        "egg-chicken-roll": "a Kolkata-style egg chicken roll partly wrapped in paper, the egg-coated paratha filled with chicken pieces, onions and sauce spilling from the open end",
        "chicken-sweet-corn-soup": "a bowl of thick creamy Indo-Chinese chicken sweet corn soup with visible corn kernels and shredded chicken, steam rising, soup spoon beside it",
    },
    "transportation": {
        "bicycle": "a classic bicycle standing on its kickstand, side view",
        "electric-scooter": "a modern electric kick scooter, side view",
        "moped": "a classic Vespa-style moped scooter, side view",
        "motorcycle": "a sport motorcycle, side view",
        "car": "a modern red sedan car, three-quarter front view",
        "truck": "a large delivery truck on a road, side view",
        "bus": "a colorful city public transit bus, side view",
        "train": "a modern passenger train at a station platform, side view",
        "aeroplane": "a commercial passenger airplane in flight against a blue sky",
        "rocket": "a space rocket on a launch pad ready for takeoff",
        "van": "a typical white Mercedes Sprinter panel van parked on a quiet street, side view, tall boxy body and sliding side door clearly visible",
        # Extra looks per vehicle (-2, -3) so the word generalizes beyond one
        # picture; concepts.js lists them in `images` arrays.
        "bicycle-2": "a small colorful children's bicycle with training wheels and a little basket, side view",
        "bicycle-3": "a rugged green mountain bike with thick knobbly tires on a dirt trail, side view",
        "electric-scooter-2": "a bright green shared rental electric kick scooter parked on a city sidewalk, side view",
        "electric-scooter-3": "a sleek matte black electric kick scooter standing ready to ride on its kickstand, the tall handlebar stem fully UNFOLDED and upright with the T-shaped handlebar at the top at full riding height, glowing headlight on the stem, three-quarter view",
        "moped-2": "a red delivery moped with a big square delivery box on the back rack, side view",
        "moped-3": "a mint green retro moped scooter with a round chrome headlight parked on a cobblestone street, three-quarter view",
        "motorcycle-2": "a big black cruiser motorcycle with shiny chrome and wide handlebars, side view",
        "motorcycle-3": "an orange off-road dirt bike with knobbly tires on a dirt track, side view",
        "car-2": "a family SUV in metallic blue parked in a driveway, three-quarter front view",
        "car-3": "a small round yellow hatchback car on a sunny city street, three-quarter front view",
        "truck-2": "a big red semi truck pulling a long silver trailer on a highway, side view",
        "truck-3": "a blue pickup truck with an open cargo bed parked on a country road, three-quarter view",
        "bus-2": "a bright yellow school bus on a suburban street, side view",
        "bus-3": "a red double-decker bus driving on a city street, three-quarter front view",
        "train-2": "a sleek white high-speed bullet train speeding through green countryside, three-quarter front view",
        "train-3": "a classic black steam locomotive puffing white steam, pulling red carriages through hills, side view",
        "aeroplane-2": "a small single-propeller airplane, white with a red stripe, parked on a grassy airfield, three-quarter view",
        "aeroplane-3": "a giant passenger jumbo jet taxiing on an airport runway, three-quarter front view",
        "rocket-2": "a space rocket blasting off into a blue sky with bright orange flames and big billowing white smoke clouds",
        "rocket-3": "a tall white space rocket standing on a launch pad at sunset with its tower beside it",
        "van-2": "a cheerful pastel pink ice cream van with a big serving window parked by a park, side view, no lettering",
        "van-3": "a classic cream and turquoise camper van parked by a beach, side view",
        # Tanker: two looks, same word — milk and fuel
        "tanker-milk": "a gleaming stainless-steel milk tanker truck with a long round polished silver tank, painted with a simple black-and-white cow-spot pattern band, driving on a country road past green dairy fields, side view, no lettering",
        "tanker-fuel": "a petroleum fuel tanker truck with a long round white tank, red and white hazard stripes and a small orange hazard panel, parked at a fuel depot, side view, no lettering",
    },
    "profession": {
        "doctor": "a doctor in a white coat examining a patient with a stethoscope in a bright medical office",
        "nurse": "a nurse in blue scrubs with a stethoscope around the neck, standing in a hospital ward with a warm smile",
        "air-hostess": "a smiling flight attendant in uniform serving food trays to passengers inside an airplane cabin",
        "teacher": "a teacher standing at a whiteboard with diagrams, teaching an engaged class of students",
        "firefighter": "a firefighter in full yellow turnout gear and helmet actively fighting a fire, holding a fire hose with water spraying onto bright orange flames, dramatic action scene with smoke and a red fire truck visible in the background",
        "police-officer": "a police officer in uniform with a badge, standing next to a police car",
        "astronaut": "an astronaut in a white spacesuit on a spacewalk outside the International Space Station, tethered to the ISS structure with solar panels visible, the curved blue Earth glowing in the background, stars in space",
        "pilot": "an airline pilot in uniform sitting in an airplane cockpit surrounded by instruments and controls",
        "chef": "a chef in a white double-breasted jacket and tall white hat, cooking in a professional kitchen",
        "farmer": "a farmer in overalls and a straw hat, standing in a green field with a tractor in the background",
        "scientist": "a scientist in a white lab coat carefully mixing colorful chemicals in test tubes and beakers in a laboratory",
        "software-engineer": "a software engineer sitting at a desk with dual monitors displaying colorful code and data visualization plots",
        "construction-worker": "a construction worker wearing a yellow hard hat and orange safety vest, working on a building site",
        "artist": "an artist in a paint-splattered apron, painting on a canvas with a palette of colorful paints in hand",
        "musician": "a musician playing an acoustic guitar on a small stage with warm spotlight lighting",
        "postman": "a friendly postman in a blue uniform and cap, holding letters and a brown leather mail bag, standing next to a red mail truck on a sunny suburban street",
        "dentist": "a dentist in a white coat and face mask leaning over a patient lying in a dental chair with mouth open, gently examining the patient's teeth with a small dental mirror and probe, a large anatomical teeth model visible on the counter in the background, bright clean modern dental office",
        "veterinarian": "a veterinarian in a white coat with a stethoscope, gently examining a small puppy on an exam table in a bright animal clinic",
        "baker": "a baker in a white apron and chef hat, holding a tray of freshly baked golden bread, standing in a warm bakery with breads and pastries on shelves behind",
        "mechanic": "a mechanic in blue coveralls holding a wrench, working on the engine of a car with the hood open, in a well-lit garage workshop",
        "magician": "a magician in a black tuxedo with a top hat and red bow tie, waving a wand to perform a trick, with a white rabbit appearing from a black top hat on a small table, theatrical stage lighting",
    },
    "fruits": {
        "apple": "a shiny red apple with a small green leaf on the stem",
        "banana": "a ripe yellow banana, slightly curved",
        "orange": "a bright orange citrus fruit, whole and round",
        "grapes": "a bunch of purple grapes on a small vine stem",
        "strawberry": "a fresh red strawberry with green leaves on top",
        "watermelon": "a slice of watermelon showing red flesh and green rind",
        "mango": "a single ripe Alphonso mango with the classic curved kidney shape, golden yellow skin with a slight orange-red blush, small stem with a green leaf visible at the top",
        "pineapple": "a whole pineapple with its spiky green crown",
        "cherry": "a pair of red cherries with stems and a green leaf",
        "peach": "a ripe fuzzy peach with a small leaf, warm pink-orange color",
        "pear": "a green pear standing upright",
        "kiwi": "a kiwi fruit cut in half showing green flesh and black seeds",
        "blueberry": "a small pile of fresh blueberries, deep blue-purple color",
        "lemon": "a bright yellow lemon, whole fruit",
        "coconut": "a whole brown coconut and a half showing white flesh inside",
    },
    "vegetables": {
        "carrot": "a fresh orange carrot with green leafy top",
        "tomato": "a ripe red tomato with a small green stem, round and shiny",
        "potato": "a whole russet potato, brown skin with natural texture",
        "onion": "a whole yellow onion with papery golden skin",
        "broccoli": "a fresh green broccoli floret with thick stem",
        "corn": "a fresh ear of corn with bright yellow kernels and green husk pulled back",
        "peas": "an open green pea pod showing round green peas inside",
        "cucumber": "a fresh whole green cucumber with small bumps on skin",
        "bell-pepper": "a vibrant red bell pepper, whole and shiny",
        "spinach": "a bunch of fresh green spinach leaves",
        "cauliflower": "a whole white cauliflower head with green leaves around the base",
        "pumpkin": "a round orange pumpkin with a green stem on top",
        "eggplant": "a glossy dark purple eggplant with green stem cap",
        "cabbage": "a whole green cabbage head with layered leaves",
        "mushroom": "a fresh white button mushroom with smooth round cap and short stem",
    },
    "tools": {
        "nail": "a single steel nail with a flat head and pointed tip, side view",
        "hammer": "a classic claw hammer with a wooden handle and steel head",
        "screw": "a single steel Phillips head screw, side view showing the threads",
        "screwdriver": "a Phillips head screwdriver with a yellow and black handle",
        "bolt": "a single steel hex bolt with visible threads, side view",
        "nut": "a single steel hexagonal nut, three-quarter view showing the hex shape and threaded hole",
        "spanner": "a chrome open-end combination spanner wrench, side view",
        "pliers": "a pair of combination pliers with red and black rubber handles",
        "grip-pliers": "a pair of locking grip pliers (vise-grips) with curved jaws and lever release",
        "pipe-wrench": "a heavy-duty pipe wrench with adjustable jaw and red handle",
        "wood-saw": "a hand wood saw with a wooden handle and large toothed blade",
        "hacksaw": "a hacksaw with a metal frame, blue handle, and thin blade for cutting metal",
        "electric-drill": "a cordless electric drill with a yellow and black body, chuck, and drill bit attached",
        "tape-measure": "a retractable yellow tape measure with the tape partially extended",
        "safety-goggles": "a pair of clear safety goggles with adjustable strap",
    },
    "bodyparts": {
        "head": "a child's head from the side view, focused on the head shape with the background blurred",
        "hair": "a child's hair, camera focused tightly on the hair with the rest of the head softly blurred",
        "face": "a child's face from the front, focused on the facial features with background blurred",
        "eyes": "a child's eyes, camera focused on the eyes with the rest of the face softly blurred",
        "eyebrows": "a child's eyebrows, camera focused on the eyebrow area with the rest of the face softly blurred",
        "nose": "a child's nose, camera focused on the nose with the rest of the face softly blurred",
        "ear": "a child's ear from the side, camera focused on the ear with everything else blurred",
        "lips": "a child's lips, camera focused on the lips with the rest of the face softly blurred",
        "teeth": "a child smiling showing teeth, camera focused on the teeth with the rest blurred",
        "tongue": "a child playfully sticking out their tongue, focused on the tongue with the rest blurred",
        "chin": "a child's chin, camera focused on the chin and jawline with the rest blurred",
        "cheeks": "a child's cheeks, camera focused on the rosy cheek area with the rest blurred",
        "shoulders": "a child's shoulders from the front, camera focused on the shoulders with the rest blurred",
        "arm": "a child's outstretched arm, camera focused on the arm with everything else blurred",
        "hand": "a child's open hand with fingers spread, focused on the hand with the rest blurred",
        "fingers": "a child's fingers spread apart, camera focused on the fingers with the rest blurred",
        "belly": "a child's belly or tummy, camera focused on the belly with everything else blurred",
        "foot": "a child's bare foot, camera focused on the foot with the background blurred",
        "toes": "a child's bare toes, camera focused tightly on the toes with the rest blurred",
    },
    "emotions": {
        "happy": "happy, with a big bright smile and sparkling eyes",
        "sad": "sad, sitting on the floor with a broken toy in front of them, droopy eyes and a tear on the cheek",
        "angry": "angry, with furrowed brows, a frown, and clenched fists",
        "surprised": "surprised, with wide open eyes, raised eyebrows, and an open mouth",
        "scared": "scared, with wide fearful eyes, raised shoulders, and hands near the face",
        "excited": "excited, jumping with arms raised, huge smile, and sparkling eyes",
        "tired": "tired, yawning on a bed with droopy eyes, cozy blankets and pillows around them",
        "confused": "confused, with a tilted head and puzzled expression, puzzle pieces scattered on the floor around them",
        "shy": "shy, a little girl shyly peeking out from behind her parent's legs, blushing cheeks",
        "love": "feeling love, hugging a big red heart with closed happy eyes",
        "silly": "being silly, making a funny face with tongue out and crossed eyes",
    },
    # Realistic variants of the emotions lesson (diverse adults, with a
    # visible cause for the emotion where it helps comprehension).
    # Output goes to public/concepts/emotions/real/ — see OUTPUT_DIRS.
    "emotions-real": {
        "happy": "a young woman with a big genuine smile and bright sparkling eyes, holding a small wrapped gift box she has just received",
        "sad": "a middle-aged man sitting on a park bench with sad teary eyes and drooping shoulders, looking down at his dropped ice cream cone splattered on the ground beside the bench",
        "angry": "a woman with furrowed brows, a tight frown and crossed arms, glaring at a smartphone with a badly cracked screen lying on the table in front of her",
        "surprised": "a man with wide open eyes, raised eyebrows and open mouth, hands on his cheeks, as colorful confetti falls around him at a surprise birthday party",
        "scared": "a young man in genuine terror, leaning far backward away from a garden fence — eyes stretched extremely wide, eyebrows raised high, mouth wide open in a frightened scream, both arms thrown up to shield his face, body twisted away mid-retreat — as a powerful muscular pitbull growls fiercely at him with front paws up on the fence, wrinkled muzzle, lips fully pulled back baring sharp teeth, ears back, intense aggressive stare, muscles bulging",
        "excited": "an excited young woman jumping with both arms raised high and a huge open-mouthed smile of joy, colorful celebration around her",
        "tired": "a tired man yawning widely on a cozy couch in warm evening lamplight, droopy half-closed eyes, one hand covering his mouth",
        "confused": "a confused woman scratching her head with a puzzled frown and tilted head, holding a large unfolded road map turned the wrong way around",
        "shy": "a shy young woman with a small bashful smile and blushing cheeks, shoulders raised, partly hiding the lower half of her face behind her hands",
        "love": "a woman with a gentle loving smile and softly closed eyes, warmly hugging a small fluffy puppy close to her chest",
        "silly": "a man making a silly goofy face with his tongue sticking out and crossed eyes, wearing a colorful party hat",
    },
    "household": {
        "cup": "a single ceramic coffee mug with a handle, side view",
        "plate": "a single round white ceramic dinner plate, top-down view",
        "bowl": "a single white ceramic bowl, three-quarter view",
        "frying-pan": "a black non-stick frying pan with a handle, three-quarter view",
        "cookies": "a small stack of round chocolate chip cookies",
        "spatula": "a kitchen spatula with a black handle and silicone head, side view",
        "spoon": "a single stainless steel dinner spoon, top-down view",
        "fork": "a single stainless steel dinner fork, top-down view",
        "toothbrush": "a single colorful toothbrush with bristles, side view",
        "toothpaste": "a tube of white and blue toothpaste lying on its side, cap on",
        "computer": "a desktop computer with a monitor, keyboard, and mouse on a desk, three-quarter view",
        "laptop": "a modern silver laptop computer, open with screen on, three-quarter view",
        "standing-fan": "a tall white pedestal standing fan, full body visible, front view",
        "tv": "a flat screen television on a TV stand, screen displaying a colorful nature scene, front view",
        "christmas-tree": "a beautifully decorated Christmas tree with colorful ornaments, lights, and a star on top, full tree visible",
        "dining-table": "a wooden dining table with four matching chairs around it, three-quarter view",
        "mirror": "a rectangular wall mirror with a simple wooden frame, hanging on a plain wall",
        "table": "a simple wooden study table with four legs, three-quarter view",
        "chair": "a single wooden dining chair, three-quarter view",
        "bed": "a neatly made double bed with white sheets, fluffy pillows, and a soft blanket, three-quarter view",
        "toys": "a colorful pile of children's toys including a fluffy brown teddy bear, a wooden toy train, and a stack of colorful building blocks, on a clean floor",
        "phone": "a modern smartphone lying flat on a clean surface with a colorful home screen visible, top-down view",
        "washing-machine": "a white front-loading washing machine, full appliance visible, front view",
        "fridge": "a tall double-door stainless steel refrigerator, full appliance visible, front view",
        "lamp": "a table lamp with a fabric shade and warm glowing bulb, on a small side table",
        "door": "a closed wooden front door with a brass doorknob, front view",
        "keys": "a small bunch of metal house keys on a simple keyring",
        "shoes": "a pair of children's sneakers placed side by side, three-quarter view",
        "jacket": "a child's cozy winter jacket with a hood, hanging on a hanger or laid flat",
        "shoe-stand": "a wooden shoe rack with several pairs of shoes neatly arranged on its shelves, three-quarter view",
        "umbrella": "an open colorful umbrella with a curved handle, three-quarter view",
        "clock": "a round analog wall clock with large clear numbers and easy-to-see hands, hanging on a plain wall, front view",
        "peel": "an empty yellow banana peel lying open on a clean surface, the fruit already eaten, clearly just the peel",
    },
    "weather": {
        "sunny": "a real photograph of bright sunny weather over a green meadow, the real sun blazing in a clear blue sky with natural glare and lens flare, everything bathed in golden sunlight — strictly photographic, absolutely no cartoon or illustrated elements",
        "cloudy": "cloudy weather over rolling green hills, the sky completely filled with big puffy grey and white clouds",
        "rainy": "rainy weather on a quiet street, heavy rain falling with visible raindrops, wet shiny pavement and puddles with ripples",
        "foggy": "foggy weather in a quiet park, thick white fog softening trees and a path into pale silhouettes",
        "windy": "windy weather in a park, trees bending strongly in the wind with leaves flying through the air",
        "snowy": "snowy weather over a cottage and pine trees, thick snowflakes falling, ground and roofs covered in fresh white snow",
        "stormy": "stormy weather over a field, dark dramatic storm clouds and a bright lightning bolt in the distance, edge-to-edge full-bleed photograph with no border or frame",
    },
    "construction": {
        "digger": "a yellow excavator digger with its articulated arm and bucket raised mid-dig",
        "crane": "a tall yellow mobile crane with its long boom extended up into the sky, lifting a load on a hook",
        "bulldozer": "a yellow bulldozer with a wide front blade pushing a small mound of earth",
        "dump-truck": "a large yellow dump truck with its open cargo bed full of earth",
        "concrete-mixer": "a concrete mixer truck with a large striped rotating drum",
        "steam-roller": "a yellow road roller with a big smooth metal drum flattening fresh asphalt",
        "forklift": "a yellow forklift lifting a wooden pallet on its two front forks",
        "wrecking-ball": "a crane swinging a huge heavy wrecking ball on a chain",
    },
    "gadgets": {
        "phone": "a modern smartphone standing upright with a colorful home screen visible, front view",
        "tablet": "a modern tablet computer propped at a slight angle with a colorful screen visible, front view",
        "laptop": "a modern silver laptop computer, open with a colorful screen on, three-quarter view",
        "keyboard": "a computer keyboard with clearly visible keys, top-down three-quarter view",
        "mouse": "a computer mouse with a scroll wheel, three-quarter view",
        "headphones": "a pair of large over-ear headphones with a padded headband, three-quarter view",
        "earphones": "a pair of small white wireless earbuds next to their open charging case",
        "camera": "a digital camera with a prominent round lens, three-quarter view",
        "remote": "a TV remote control with colorful rubber buttons, three-quarter view",
        "drone": "a quadcopter camera drone with four rotors, hovering in the air, three-quarter view",
        "smartwatch": "a smartwatch with a colorful watch face, strap open, three-quarter view",
        "speaker": "a portable wireless speaker with a visible fabric grille, three-quarter view",
    },
    "outside": {
        "road": "an empty two-lane road with a yellow center line curving gently through green countryside",
        "fence": "a white wooden picket fence along a garden with green grass and a few flowers",
        "gate": "a garden gate in a low fence, slightly ajar, with a path leading through it",
        "tunnel": "the arched entrance of a road tunnel going into a green hillside",
        "bridge": "a small arched stone footbridge crossing a calm stream in a park",
        "street-lamp": "a classic black street lamp glowing warmly at dusk on a tidy sidewalk",
        "drain": "a metal storm drain grate at the edge of a street curb, seen from above at an angle",
        "playground": "a colorful children's playground with a slide, swings, and a climbing frame on soft ground",
        "swing": "a children's swing set with two swings in a sunny playground",
        "slide": "a colorful children's slide in a sunny playground",
        "park-bench": "a classic wooden park bench on a path under a leafy tree",
        "mailbox": "a cheerful red curbside mailbox on a wooden post with its little flag up",
        "bell": "a large bronze church-style bell with a rope, hanging in a small open bell tower against a blue sky",
    },
    "sea-creatures": {
        "fish": "a colorful tropical clownfish with bright orange and white stripes, swimming gracefully, full body visible",
        "sea-horse": "a small bright yellow seahorse with a curled tail, side view, full body visible",
        "octopus": "a reddish-purple octopus with tentacles spread out, full body visible",
        "dolphin": "a friendly bottlenose dolphin swimming, full body visible from the side",
        "whale": "a majestic humpback whale swimming, full body visible from the side",
        "shark": "a great white shark swimming, full body visible from the side",
        "crab": "a bright red crab with claws raised, on the sandy ocean floor, full body visible from above",
        "lobster": "a bright red lobster with large claws, on the sandy ocean floor, full body visible",
        "shrimp": "a fresh pink shrimp curled, full body visible from the side",
        "jellyfish": "a translucent moon jellyfish with long flowing tentacles, floating in clear blue water, full body visible",
        "oyster": "an open oyster shell on the sandy ocean floor, showing the pearl-like inside",
        "mussels": "a small cluster of dark blue-black mussel shells, partially open, on a rocky surface",
        "coral": "a vibrant cluster of colorful coral reef with branching shapes in pink, orange, and purple",
    },
    "opposites": {
        "big": "a gigantic friendly green dinosaur towering so tall it nearly fills the whole frame",
        "small": "a teeny-tiny red ladybug sitting on a wide green leaf, lots of open space around it to show how little it is",
        "hot": "a glowing campfire with dancing orange flames and a marshmallow toasting on a stick beside it",
        "cold": "an ice-cream cone stacked with frosty scoops, sparkling snowflakes and a light dusting of frost around it",
        # Up/down: the same cat and kitchen, cat on the fridge vs on the
        # floor. The shipped down.webp is a gpt-image-2 image EDIT of
        # up.webp ("move the cat down to the floor beside the fridge, change
        # nothing else"), so a text regen from the down prompt loses the match.
        "up": "a fluffy grey-and-white cat curled up high UP on top of a tall mint-green refrigerator in a simple sunny kitchen, the full refrigerator visible from floor to top so the height is obvious, the cat peeking over the edge with a big smile, nothing on the floor",
        "down": "the same fluffy grey-and-white cat sitting DOWN on the floor right next to the bottom of the same tall mint-green refrigerator in the same simple sunny kitchen, looking up with a happy face, the top of the refrigerator completely empty",
        "happy": "a bouncing golden puppy mid-leap with a huge doggy grin, ears flying and tail wagging",
        "sad": "a droopy-eared puppy sitting with big watery eyes and one single tear rolling down its cheek",
        "light": "the inside of a cozy children's bedroom in the evening with the ceiling light and bedside lamp switched on, the whole room bright and warm, toys and bed clearly visible",
        "dark": "the same cozy children's bedroom at night with the main lights switched off, only a small bedside lamp glowing dimly with a soft warm halo, the rest of the room in deep blue shadow but the bed and toys still gently visible",
        "open": "a big storybook lying with its covers spread wide open, pages fanned out",
        "close": "the same big storybook shut tight, cover closed flat with nothing peeking out",
        "full": "a toy box packed all the way to the top with colorful balls, blocks, and stuffed animals spilling over the rim",
        "empty": "the same toy box with absolutely nothing inside, just its bare walls and floor showing",
        "wet": "a child in a yellow raincoat and boots splashing through a rain puddle, raindrops and splashes flying",
        "dry": "a child in a sun hat standing on warm dry sand under a bright sun, not a drop of water anywhere",
        "long": "a toy train with a very long line of colorful cars stretching all the way across the picture",
        "short": "a toy train with only one little car behind the engine, small and compact in the center",
        "loud": "a roaring lion with its mouth wide open and big bold colorful sound waves bursting out",
        "quiet": "a little kitten sleeping curled in a ball, soft z's floating gently above it",
        "soft": "an extra-woolly fluffy white sheep that looks like a walking cloud, squishy and cuddly",
        "hard": "a sturdy tortoise with a thick solid shell, patting the tough shell surface into focus",
        "clean": "a shiny red toy car gleaming after a wash, sparkle glints and a few soap bubbles floating around",
        "dirty": "the same red toy car splattered all over with brown mud, mud dripping off the wheels",
        "old": "a rusty old bicycle with faded paint, a bent basket, and creaky worn wheels",
        "new": "a brand-new shiny bicycle with sparkling paint, gleaming spokes, and a red gift bow on the handlebars",
        "day": "a sunny little farm under a bright blue sky, big cheerful sun, cows grazing on green grass",
        "night": "the same little farm under a deep starry sky, glowing crescent moon, cows asleep on the grass",
        "running": "a happy young boy running fast across a park path, arms pumping and legs stretched mid-stride, motion lines and little dust puffs behind him",
        "walking": "the same young boy walking calmly and slowly along the park path, relaxed easy pace, one foot gently in front of the other",
        "fast": "a sleek red race car zooming by at top speed, big bold motion lines streaking behind it",
        "slow": "a smiling little snail sliding along very slowly, a short gentle slime trail behind it",
        # Beautiful/ugly stays on gardens (a fixable state of a place), never
        # on people or creatures — see the note in src/data/opposites.js
        "beautiful": "a beautiful blooming flower garden bursting with tidy colorful flowers, roses and tulips in neat beds, butterflies and gentle sparkles in the air",
        "ugly": "a neglected scraggly garden patch choked with tangled grey-brown weeds, drooping thorny brambles and patchy dry dirt, unkempt and gloomy but not scary, no flowers anywhere, not a single bloom or bright color",
        "inside": "a fluffy white puppy sitting snugly INSIDE a red doghouse, its happy face peeking out of the round doorway",
        "outside": "the same fluffy white puppy standing on the grass OUTSIDE beside the same red doghouse, fully visible next to it",
        "here": "a smiling little girl in a pink shirt and blue overalls standing in a wide green park, pointing straight down at a red ball sitting right at her feet, very close in the foreground",
        "there": "the same little girl pointing far away across a wide green park at the same red ball sitting tiny in the distance",
        "near": "a colorful striped hot air balloon floating very close and huge, filling most of the frame above a green meadow",
        "far": "the same colorful striped hot air balloon tiny and far away in a big open sky above the same green meadow",
        # Float/sink share one pond-cross-section framing so the only
        # difference is where the object ends up: surface vs bottom
        # The shipped float.webp was made by feeding sink.webp back to
        # Gemini as a reference image (pebble out, paper boat in) so the
        # two stills share the exact same pond — a plain text regen from
        # this prompt will lose that match
        "float": "a sunny pond seen from the side in cross-section with the water surface line clearly visible, a cute white folded paper boat resting lightly ON TOP of the water surface, clearly above the waterline with gentle ripples around its hull, clear blue water and an empty sandy bottom below",
        "sink": "the same sunny pond seen from the side in cross-section with the water surface line clearly visible, a small round grey pebble lying sunk at the very bottom on the sand, deep under the clear blue water, a few tiny bubbles rising above it, nothing floating on the surface",
        # Easy/difficult rotates four same-activity scenarios (slots pair
        # up: easy-N shows against difficult-N); the readable cue is
        # always the face — relaxed smile vs visible strain
        "easy": "a cheerful man in a red t-shirt lifting a small light pink dumbbell high overhead with just one hand, standing tall and relaxed with a big easy smile",
        "difficult": "the same slim cheerful man with short brown hair in the same red t-shirt straining to lift a huge heavy black barbell with giant weight plates only up to his knees, knees bent, arms shaking, cheeks puffed and face scrunched with effort, little sweat drops flying",
        "easy-2": "a happy toddler playing with a tiny simple bead-maze toy that has one short gently curved wire and three chunky beads, sliding a bead along with one finger, smiling proudly",
        "difficult-2": "the same happy toddler staring puzzled at a giant tangled bead-maze toy with many twisting looping colorful wires and dozens of beads, scratching their head with a furrowed thinking face",
        "easy-3": "a happy little girl with a brown bob haircut in a rainbow striped t-shirt at a wooden table finishing a simple toddler jigsaw puzzle with only three big chunky pieces, holding one classic jigsaw puzzle piece with bumpy knobs in her hand, about to fit it into the last matching empty jigsaw-shaped gap, proud smile",
        "difficult-3": "the same little girl with the same brown bob haircut and the same rainbow striped t-shirt, no glasses, at the same wooden table overwhelmed by a huge jigsaw puzzle of hundreds of tiny scattered pieces covering the whole tabletop, hands on her head, puzzled frowning face",
        "easy-4": "a smiling girl walking along easily carrying one small picture book under her arm, light springy steps",
        "difficult-4": "the same girl staggering under a giant wobbly stack of heavy books piled way over her head, knees bending, arms wrapped around the pile, strained face peeking out from the side",
        # Up/down second slot: a plain arrow, the most direct sign of the word
        "up-arrow": "one big chunky glossy bright green 3D arrow pointing straight UP toward the top of the picture, standing alone in the center",
        "down-arrow": "the same big chunky glossy bright green 3D arrow pointing straight DOWN toward the bottom of the picture, standing alone in the center",
        # Young/old: the same character at two ages (slot 1 a boy and the
        # grandpa he becomes, slot 2 a woman's face at ~25 and ~70) — always warm and dignified, never a joke about age. Old already
        # names the rusty bicycle (Old/New), hence old-grandpa / old-woman
        "young": "a cheerful little boy about four years old with brown hair and a red knitted sweater, standing in a sunny garden, waving with a big smile",
        "old-grandpa": "the same character grown into a kind old grandpa with white hair, a white mustache and gentle wrinkles, wearing the same red knitted sweater, standing in the same sunny garden leaning on a wooden walking stick, waving with a warm smile",
        # Slot 2 is a face portrait: the same woman at ~25 and ~70. The
        # shipped old-woman.webp is a Gemini age-edit of young-2.webp so it
        # is unmistakably the same person.
        "young-2": "a close-up head-and-shoulders portrait of a cheerful young woman about 25 years old with long dark brown hair, warm brown eyes and a gentle smile, wearing a teal top, facing the viewer",
        "old-woman": "the same woman aged to about 70: silver-white hair in the same style, soft wrinkles around her eyes and mouth, the same warm brown eyes, gentle smile and teal top, facing the viewer",
        # Smooth/bumpy: the same road with no vehicles (bumpy is a Gemini
        # image-edit of smooth — identical surroundings, potholes added), then
        # a ball (bumpy-2 restyled from a user-supplied photo of a nubby
        # sensory ball; smooth-2 is an edit of it with the nubs removed).
        # Text regens from these prompts lose the same-scene match.
        "smooth": "an empty country road stretching straight ahead to the horizon through golden grass fields under a bright blue sky with fluffy white clouds, perfectly smooth even dark asphalt with white center dashes, no cars, no vehicles, no people, viewed from the middle of the road at a low angle",
        "bumpy": "the same empty country road through the same golden fields, its surface broken and bumpy with many potholes, cracks, lumps and little puddles, no cars, no vehicles, no people",
        "smooth-2": "a perfectly smooth round shiny yellow rubber ball with no bumps at all",
        "bumpy-2": "a round yellow rubber sensory ball covered all over in little rounded nubs",
    },
    "opposites-scenes": {
        "big-small-scene": "a great big dog and a tiny kitten sitting side by side on the same rug, the size difference dramatic and clear",
        "hot-cold-scene": "a table with a steaming bowl of noodle soup on one side and an ice-cream sundae with frost on the other",
        "up-down-scene": "a tall tree with one squirrel perched at the very top and another squirrel at the bottom on the ground",
        "happy-sad-scene": "two puppies side by side: one leaping joyfully with a huge grin, the other drooping with a single tear",
        "light-dark-scene": "one lamp lighting one half of a room brightly while the other half sits in deep blue shadow",
        "open-close-scene": "two identical lunchboxes side by side: one flipped wide open showing food inside, one snapped firmly shut",
        "full-empty-scene": "two identical baskets side by side: one overflowing with red apples, one with nothing inside at all",
        "wet-dry-scene": "two towels on a clothesline: one dripping wet with water droplets falling, one dry and fluttering in the breeze",
        "long-short-scene": "two toy trains on parallel tracks: one very long with many colorful cars, one short with a single car",
        "loud-quiet-scene": "a lion roaring with big sound waves on one side while a kitten sleeps peacefully on the other",
        "soft-hard-scene": "a fluffy woolly sheep standing beside a tortoise with a thick solid shell",
        "clean-dirty-scene": "two red toy cars side by side: one sparkling clean and shiny, one caked in dripping brown mud",
        "old-new-scene": "two bicycles side by side: one rusty, faded and bent, one brand-new and shiny with a red gift bow",
        "day-night-scene": "a rolling hill landscape split by weather magic: bright sun and blue sky over one half, moon and stars over the other",
        "running-walking-scene": "two children side by side on a park path: one running fast with motion lines and flying hair, the other strolling slowly and calmly",
        "fast-slow-scene": "a red race car zooming past with big speed lines on one side while a smiling snail slides slowly along on the other side",
        "beautiful-ugly-scene": "a garden split down the middle: one half bursting with tidy colorful blooming flowers and butterflies, the other half a scraggly patch of tangled thorny grey-brown weeds",
        "inside-outside-scene": "two identical red doghouses side by side: a white puppy sitting inside one with its face in the doorway, and another white puppy standing on the grass outside the other",
        "here-there-scene": "a child in a park with one red ball sitting right at the child's feet in the near foreground, and an identical red ball sitting tiny far away in the distance on the same lawn",
        "near-far-scene": "two identical striped hot air balloons in one sky: one very close and huge on one side, the other tiny and far away near the horizon on the other side",
        "float-sink-scene": "a sunny pond seen from the side in cross-section: a bright green leaf floating on top of the water surface on one side while a small grey pebble lies sunk on the sandy bottom deep below on the other side, the water surface line clearly visible",
        "young-old-scene": "a cheerful little boy in a red knitted sweater and a kind old grandpa with white hair in the same red sweater standing side by side in a sunny garden, holding hands and smiling",
        "smooth-bumpy-scene": "two yellow rubber balls side by side on a soft pastel floor: one perfectly smooth and shiny, the other covered all over in little rounded nubs",
        "easy-difficult-scene": "the same cheerful man in a red t-shirt twice side by side: on one side lifting a tiny pink dumbbell overhead with one hand and an easy relaxed smile, on the other side straining red-faced with puffed cheeks under a huge heavy black barbell he can barely lift to his knees",
    },
    # Nature concepts support several photo variants per item; filenames are
    # suffixed -1, -2, … and listed in src/data/concepts.js `images` arrays.
    "nature": {
        "waterfall-1": "a tall powerful waterfall cascading down mossy rock cliffs into a clear pool, white falling water clearly visible",
        "mountain-1": "a majestic snow-capped mountain peak rising against a clear blue sky, dramatic and instantly recognizable",
        "valley-1": "a lush green valley between rolling mountains, viewed from a scenic overlook, a small river winding through the middle",
        "river-1": "a wide gently flowing river with clear blue water winding through a green landscape, both banks visible",
        "lake-1": "a calm mirror-still mountain lake with a perfect reflection of trees and sky in the water",
        "beach-1": "a beautiful sandy beach where gentle turquoise waves meet golden sand, clear blue sky above",
        "ocean-1": "the vast open ocean with rolling deep-blue waves and white foam crests under a bright sky",
        "forest-1": "a lush green forest with tall trees and sunlight streaming down between the trunks onto a soft path",
        "desert-1": "golden sand dunes of a vast desert with rippled wind patterns under a clear blue sky",
        "volcano-1": "a classic cone-shaped volcano with a thin plume of smoke rising from its crater, viewed from a distance",
        "cave-1": "the entrance of a large rocky cave, dark opening framed by rugged stone, soft daylight illuminating the mouth",
        "island-1": "a small lush tropical island with palm trees surrounded by clear turquoise water, seen from above",
        "rainbow-1": "a vivid full rainbow arching over a bright green meadow after rain, all colors clearly visible",
        "cloud-1": "big puffy white cumulus clouds floating in a bright blue sky, soft and cotton-like",
        "sun-1": "the bright golden sun glowing in a clear sky at golden hour, warm rays spreading over a soft landscape below",
        "moon-1": "a large detailed full moon glowing in a dark night sky, craters clearly visible",
        "stars-1": "a brilliant starry night sky filled with twinkling stars over a dark silhouetted horizon",
        "snow-1": "a peaceful snowy landscape with evergreen trees blanketed in fresh white snow, soft winter light",
        "lightning-1": "a dramatic bolt of lightning striking down from dark storm clouds over an open landscape",
        "glacier-1": "a massive blue-white glacier meeting dark water, with a floating iceberg, crisp arctic light",
        # Second variants: same concept, deliberately different scene/angle
        # so repeat visits show the idea in a fresh way
        "waterfall-2": "a wide curtain waterfall thundering over a rocky ledge into a misty plunge pool, viewed from the front at a distance, spray rising",
        "mountain-2": "a rugged rocky mountain range with sharp snow-dusted peaks glowing orange at sunrise, dramatic alpine scenery",
        "valley-2": "a broad sunlit valley seen from a hilltop, patchwork of green meadows and wildflowers between gentle rolling hills",
        "river-2": "a calm forest river flowing between tree-lined banks, seen from low over the water, soft morning mist",
        "lake-2": "a bright turquoise alpine lake surrounded by pine trees and tall mountains under a sunny sky",
        "beach-2": "a white-sand tropical beach at golden sunset, gentle foamy waves washing ashore and a few seashells on the sand",
        "ocean-2": "powerful deep-blue ocean waves crashing against dark coastal rocks, white spray flying, bright daylight",
        "forest-2": "a colorful autumn forest with golden and red leaves, a carpet of fallen leaves on the ground, warm light",
        "desert-2": "a rocky desert landscape with tall green saguaro cactus plants under a blazing blue sky",
        "volcano-2": "an erupting volcano at dusk with glowing bright red-orange lava flowing down its dark slopes, ash cloud rising from the crater",
        "cave-2": "the inside of a large cave with dramatic stalactites hanging from the ceiling and stalagmites rising from the floor, warm golden light",
        "island-2": "a small green island with a few palm trees in the middle of a calm turquoise sea, viewed from the water level with sky above",
        "rainbow-2": "a brilliant double rainbow stretching across a dramatic sky over a calm lake, colors reflected in the water",
        "cloud-2": "one giant towering puffy white cumulus cloud in a deep blue sky, seen from a hillside meadow below",
        "moon-2": "a bright crescent moon in a deep twilight-blue evening sky above a dark silhouetted treeline",
        "sun-2": "the sun rising over a calm ocean horizon, golden light path reflected across the water",
        "stars-2": "the bright band of the Milky Way stretching across a clear night sky above dark mountain silhouettes",
        "snow-2": "snowflakes falling gently over a white winter meadow, snow-covered pine branches in the foreground",
        "lightning-2": "multiple branching lightning bolts lighting up a dark purple night sky over the sea",
        "glacier-2": "a vast glacier like a frozen river of ice winding between dark mountain ridges, seen from above, deep blue crevasses visible",
        # States-of-water trio + stone/pebbles (added Aug 2026)
        "ice-1": "clear sparkling ice cubes in a small glass bowl, frosty and glistening, close up",
        "ice-2": "long clear icicles hanging from a snowy branch, sparkling in winter sunlight",
        "water-1": "crystal-clear water being poured into a drinking glass, splashing and sparkling, close up",
        "water-2": "clear blue water with gentle ripples and sunlight sparkles, seen up close",
        "steam-1": "thick white steam rising from a kettle spout, the curling steam clearly visible against a plain background",
        "steam-2": "white steam rising gently from a natural hot spring pool among rocks in the morning light",
        "stone-1": "one large smooth grey stone resting on green grass, close up",
        "stone-2": "a big round river stone sitting on sand beside a stream, warm sunlight",
        "pebbles-1": "a pile of small smooth colorful pebbles in greys, whites and browns, close up",
        "pebbles-2": "small round pebbles covering a river bank at the edge of clear shallow water, close up",
    },
    "bugs": {
        "butterfly": "a colorful monarch butterfly with wings spread open, resting on a flower",
        "bee": "a fuzzy honeybee collecting nectar on a bright yellow flower, wings and stripes clearly visible",
        "ladybug": "a bright red ladybug with black spots crawling on a green leaf",
        "ant": "a black garden ant walking on a twig, body segments clearly visible",
        "snail": "a garden snail with a spiral brown shell gliding slowly on a leaf, eye stalks extended",
        "grasshopper": "a bright green grasshopper perched on a blade of grass, long back legs clearly visible",
        "dragonfly": "a dragonfly with transparent shimmering wings perched on a reed near water",
        "caterpillar": "a plump green and yellow striped caterpillar crawling along a leafy branch",
        "spider": "a small friendly-looking garden spider sitting in the center of a dew-covered web",
        "firefly": "a firefly on a leaf at dusk with its abdomen glowing warm yellow-green light",
        "beetle": "a shiny iridescent green jewel beetle standing on a leaf, rounded shell clearly visible",
        "worm": "a pink earthworm crawling on rich brown garden soil next to small green sprouts",
    },
    "space": {
        "sun": "the Sun as seen by a solar telescope, a glowing orange-yellow ball of plasma with visible solar flares and surface texture, filling most of the frame",
        "moon": "the full Moon photographed through a telescope, grey cratered surface with maria and craters in crisp detail, filling most of the frame",
        "mercury": "the planet Mercury from spacecraft imagery, a grey-brown heavily cratered rocky planet, full sphere visible",
        "venus": "the planet Venus from spacecraft imagery, a full sphere wrapped in thick creamy yellow-white swirling clouds",
        "earth": "the planet Earth from space, the classic blue marble with blue oceans, green-brown continents and white swirling clouds, full sphere visible",
        "mars": "the planet Mars from spacecraft imagery, the red planet with rusty orange-red surface, dark markings and a white polar ice cap, full sphere visible",
        "jupiter": "the planet Jupiter from spacecraft imagery, a full sphere with orange, brown and cream cloud bands and the Great Red Spot clearly visible",
        "saturn": "the planet Saturn from spacecraft imagery, a pale golden sphere with its magnificent bright rings fully visible at a slight tilt",
        "uranus": "the planet Uranus from spacecraft imagery, a smooth pale cyan-blue sphere with its faint thin rings tilted vertically",
        "neptune": "the planet Neptune from spacecraft imagery, a deep vivid blue sphere with faint white streaked clouds, full sphere visible",
        "stars": "a dense field of countless twinkling stars in deep space with the colorful glowing band of the Milky Way running across the frame",
        "solar-system": "the whole solar system in one view: the glowing Sun on the left with all eight planets lined up in order to the right along their orbit lines, sizes clearly distinct, Saturn's rings visible",
    },
    "traffic": {
        "traffic-light": "a standard three-light traffic signal on a pole, with the red, amber yellow, and green lights all clearly visible from top to bottom, against a clear blue sky",
        "red-light": "a traffic signal with only the red light at the top glowing brightly, the yellow and green lights dark, against a clear blue sky",
        "yellow-light": "a traffic signal with only the amber yellow light in the middle glowing brightly, the red and green lights dark, against a clear blue sky",
        "green-light": "a traffic signal with only the green light at the bottom glowing brightly, the red and yellow lights dark, against a clear blue sky",
        "stop-sign": "a red octagonal STOP sign on a post, with the white word STOP large and clearly legible",
        "yield-sign": "a downward-pointing triangular YIELD sign with a red border and white center, the word YIELD legible, on a post",
        "crosswalk": "a pedestrian crosswalk with bold bright white painted zebra stripes across a clean city street",
        "traffic-cone": "a single bright orange traffic safety cone with a reflective white band, standing on a road",
        "speed-bump": "a yellow and black striped speed bump raised across a paved road",
        "railroad-crossing": "a railroad crossing with a white X-shaped crossbuck sign and round red warning lights beside train tracks",
        "bus-stop": "a city bus stop with a clear bus-stop sign and a small shelter beside a street",
        "sidewalk": "a clean paved sidewalk running alongside a quiet street, clearly showing the pedestrian walking path",
        "roundabout": "a blue circular roundabout road sign with three curved white arrows forming a ring, on a post against a clear sky",
        "do-not-enter": "a round red Do Not Enter traffic sign with a horizontal white bar in the center, on a post against a clear sky",
        "walk-signal": "a pedestrian crossing signal box showing a glowing white walking-person WALK symbol",
        "crossing-guard": "a friendly crossing guard wearing a bright high-visibility vest, holding up a handheld STOP paddle sign at a street corner",
        "one-way": "a black and white rectangular ONE WAY traffic sign with a large arrow, on a post against a clear sky",
        "school-crossing": "a fluorescent yellow-green pentagon school-crossing sign showing two children walking, on a post against a clear sky",
    },
    # "A is for Apple" letter-sound words (src/data/letterSounds.js)
    "letter-sounds": {
        "apple": "a shiny red apple with a green leaf",
        "ant": "a cute friendly black ant with big eyes",
        "airplane": "a cheerful little passenger airplane flying among puffy clouds",
        "ball": "a colorful striped bouncy ball",
        "banana": "a bright yellow banana, slightly peeled",
        "baby": "a happy giggling baby sitting up wearing a onesie",
        "cat": "a cute orange tabby kitten sitting and smiling",
        "car": "a happy little red toy car",
        "cow": "a friendly white cow with black spots standing on grass",
        "dog": "a happy golden puppy sitting with tongue out",
        "duck": "a cute yellow duckling standing by a puddle",
        "door": "a friendly red front door with a round doorknob",
        "elephant": "a cute baby elephant with big ears waving its trunk",
        "egg": "a white egg in a straw nest, one cracked open showing a yolk beside it",
        "ear": "a friendly child's face in profile with a clearly visible ear",
        "fish": "a cute smiling orange fish blowing bubbles underwater",
        "frog": "a happy green frog sitting on a lily pad",
        "flower": "a bright pink flower with a smiling yellow center",
        "goat": "a playful white baby goat standing on grass",
        "grapes": "a bunch of shiny purple grapes with a leaf",
        "gift": "a wrapped gift box with a big red bow",
        "hat": "a cheerful yellow sun hat with a ribbon",
        "horse": "a friendly brown horse standing in a meadow",
        "house": "a cozy little house with a red roof and a chimney",
        "ice-cream": "a happy ice cream cone with a pink scoop and a cherry on top",
        "igloo": "a snug white igloo made of snow blocks on snowy ground",
        "insect": "a cute friendly ladybug on a green leaf",
        "juice": "a glass of orange juice with a striped straw and an orange slice",
        "jam": "a jar of red strawberry jam with a spoon and strawberries beside it",
        "jellyfish": "a cute smiling pink jellyfish floating underwater",
        "kite": "a colorful diamond kite with a long bowed tail flying in a blue sky",
        "key": "a shiny golden key with a heart-shaped top",
        "kangaroo": "a friendly kangaroo mom with a joey peeking from her pouch",
        "lion": "a cute lion cub with a fluffy mane sitting proudly",
        "leaf": "a single bright green leaf with visible veins",
        "lemon": "a bright yellow lemon with one slice beside it",
        "monkey": "a playful brown monkey hanging from a branch by one arm",
        "moon": "a smiling crescent moon with little stars in a night sky",
        "milk": "a glass of white milk next to a small milk jug",
        "nose": "a friendly child's smiling face with a cute button nose front and center",
        "nest": "a cozy bird nest with three little blue eggs",
        "nut": "a brown acorn with a cap, with a walnut and a peanut beside it",
        "orange": "a bright orange fruit with one peeled segment beside it",
        "owl": "a cute wide-eyed brown owl perched on a branch",
        "octopus": "a cute smiling purple octopus with curly arms underwater",
        "pig": "a happy pink piglet with a curly tail standing in grass",
        "penguin": "a cute baby penguin waddling on ice",
        "pizza": "a cheerful pizza with melted cheese and one slice pulled out",
        "queen": "a kind smiling queen with a golden crown and a purple royal cape",
        "quilt": "a colorful patchwork quilt folded on a little bed",
        "quail": "a cute round quail bird with a curled head plume",
        "rabbit": "a cute white bunny rabbit with long ears holding a carrot",
        "rainbow": "a bright rainbow arching over puffy white clouds",
        "robot": "a friendly little blue toy robot waving hello",
        "sun": "a big smiling yellow sun with soft rays",
        "star": "a golden five-pointed star with a happy face in a night sky",
        "snake": "a cute friendly green snake coiled with a smiling face",
        "tiger": "a cute tiger cub with orange and black stripes sitting",
        "train": "a happy little blue steam train with a red engine car on tracks",
        "tree": "a big friendly green tree with a thick brown trunk on a grassy hill",
        "umbrella": "a bright red open umbrella with rain drops falling around it",
        "unicorn": "a cute white unicorn with a rainbow mane and a golden horn",
        "up": "a happy child pointing up at a red balloon floating up into the sky",
        "van": "a cheerful little blue van driving on a road",
        "violin": "a shiny brown violin with a bow",
        "vegetables": "a basket of colorful vegetables: carrot, tomato, broccoli, and corn",
        "watermelon": "a big green watermelon with one juicy red slice cut out",
        "whale": "a cute smiling blue whale spouting water",
        "window": "a cozy open window with curtains and a flower pot on the sill",
        "xylophone": "a colorful toy xylophone with rainbow bars and two mallets",
        "x-ray": "a friendly cartoon x-ray picture showing the bones of a waving hand, on a light panel",
        "fox": "a cute orange fox with a fluffy tail sitting and smiling",
        "yo-yo": "a bright red yo-yo with its string making a loop",
        "yogurt": "a cup of creamy yogurt with a spoon and strawberries beside it",
        "yarn": "a ball of soft pink yarn with knitting needles",
        "zebra": "a cute baby zebra with black and white stripes standing",
        "zoo": "a cheerful zoo entrance gate with a giraffe and elephant peeking over the fence",
        "zipper": "a big colorful zipper half-open on a bright blue jacket",
    },
    # Spatial words (src/data/concepts.js prepositions) — one recurring
    # kitten + cardboard-box pair, only the position changes per picture.
    # The style prompt pins the characters; each subject states the position.
    "prepositions": {
        "inside": "the ginger kitten sitting INSIDE the open cardboard box, its head and paws peeking over the rim",
        "outside": "the ginger kitten sitting on the floor OUTSIDE the closed cardboard box, clearly beside and separate from it",
        "on": "the ginger kitten sitting proudly ON TOP of the closed cardboard box",
        "under": "the ginger kitten curled up UNDER a sturdy wooden table, the cardboard box sitting on top of the table",
        "over": "the ginger kitten leaping in mid-air OVER the closed cardboard box, a soft dotted arc showing its jump path",
        "behind": "the ginger kitten peeking out from BEHIND the cardboard box, only its head and one paw visible past the box edge",
        "in-front": "the ginger kitten sitting IN FRONT of the cardboard box, fully visible with the box clearly behind it",
        "between": "the ginger kitten sitting snugly BETWEEN two identical cardboard boxes, one on each side",
        "next-to": "the ginger kitten sitting close beside the cardboard box, side by side and almost touching, NEXT TO it",
        "around": "exactly ONE single ginger kitten running AROUND the cardboard box, mid-run at one point of a soft dotted circle path that loops all the way around the box — only one kitten in the whole picture",
        "through": "the ginger kitten walking THROUGH a cardboard box tunnel open at both ends, its head emerging from one end and tail still inside",
    },
    # 3-letter word-family words (src/data/phonics.js)
    "phonics-words": {
        "bat": "a cute friendly purple bat with round ears flying at dusk",
        "cat": "a cute orange tabby cat sitting and smiling",
        "hat": "a classic brown cowboy hat with a wide curved brim",
        "mat": "a soft fluffy pink rectangular bath mat with white daisy flowers on it, lying flat on a bathroom floor, seen from a high angle so its rectangular shape is clear, with a person standing on it wearing striped pyjama bottoms and bare feet — only their feet and lower legs up to the calves visible, the rest of the body out of frame at the top",
        "rat": "a cute grey rat with round ears holding a piece of cheese",
        "can": "a shiny tin can with a bright red label, no text on the label",
        "fan": "a cheerful electric table fan with blue blades",
        "man": "a friendly smiling man waving hello",
        "pan": "a shiny frying pan with a black handle",
        "van": "a cheerful little blue van driving on a road",
        "cap": "a bright blue baseball cap",
        "lap": "a parent sitting cross-legged with a happy toddler sitting on their lap",
        "map": "a colorful treasure map with a dotted path and a big X",
        "nap": "a cute toddler napping peacefully under a cozy blanket",
        "tap": "a shiny silver water tap with water flowing into a sink",
    },
    "leisure": {
        "snowboarding": "a smiling child in a bright orange snow jacket and helmet riding a snowboard down a sunny snowy slope, both feet strapped to the board, snow spraying",
        "ice-skating": "a happy child in a cozy sweater, mittens and helmet gliding on ice skates across a frozen outdoor rink, arms out for balance",
        "roller-blading": "a cheerful child wearing inline roller blades, a helmet, knee pads and wrist guards, skating along a sunny park path",
        "cycling": "a happy child wearing a helmet riding a bicycle along a sunny park path, pedaling",
        "skiing": "a smiling child in a blue ski suit, goggles and helmet skiing down a gentle snowy slope with two skis and ski poles",
        "sledding": "a laughing child in a puffy snowsuit sliding down a snowy hill on a red sled",
        "skateboarding": "a cheerful child wearing a helmet and knee pads riding a skateboard in a sunny skate park",
        "riding-a-scooter": "a happy little child wearing a helmet riding a three-wheel kick scooter on a sunny sidewalk, one foot pushing off",
        "swimming": "a happy child wearing swim goggles swimming in a bright blue outdoor pool, arms mid-stroke",
        "surfing": "a smiling child in a rash vest riding a small gentle wave standing on a surfboard, arms out, sunny beach behind",
        "kayaking": "a happy child in a life jacket paddling a bright yellow kayak on a calm sunny lake",
        "fishing": "a happy excited child standing on a wooden dock by a calm lake, holding up a fishing rod with a small silver fish caught and dangling clearly at the end of the line, the fish wriggling in the air just above the water, a parent beside them smiling",
        "kite-flying": "a joyful child running across a grassy hill holding the string of a colorful diamond kite flying high in a blue sky",
        "building-sandcastle": "a happy child kneeling on a sunny beach building a big sandcastle with towers, a bucket and spade beside them",
        "camping": "a happy family's small orange tent pitched in a green forest clearing, a child sitting at the tent door by a little campfire with a lantern",
        "hiking": "a cheerful child with a small backpack walking on a mountain trail holding a parent's hand, green hills and a valley behind",
        "picnic": "a happy family sitting on a red-checkered picnic blanket in a sunny park with a wicker basket, sandwiches and fruit",
        "jumping-on-trampoline": "a laughing child jumping high in the air on a round backyard trampoline with a safety net",
        "horse-riding": "a smiling child wearing a riding helmet sitting on a gentle brown pony, a grown-up leading the pony by the reins on a sunny farm",
        # seen from BEHIND — a front view had the boy facing the camera and
        # rolling the ball back toward us instead of down the lane
        "bowling": "seen from directly behind, a happy child at a bowling alley with their back to the camera, having just released a bright colorful bowling ball that rolls away from us down the shiny lane toward the white pins standing at the far end",
    },
    "buildings": {
        # framed close so the house fills most of the picture
        "house": "a cozy two-story family house with a red roof, framed fairly close so the house fills most of the picture, its front door standing open with warm light glowing inside, a parent on the porch waving, a small tricycle on the garden path, two young children playing together on the grass, a friendly dog on the lawn and a mailbox at the curb",
        "apartment-building": "a realistic gated residential community of mid-rise apartment buildings about six floors high in warm beige and red brick, rows of matching windows and small balconies with potted plants, a decorative metal entrance gate set in a low brick wall with neatly landscaped grounds and trees inside, someone watering plants on a balcony, a resident walking in through the open front door of the nearest building carrying grocery bags, a parent and toddler walking along the sidewalk outside the gate",
        "skyscraper": "a very tall glass skyscraper seen from the point of view of a person standing on the sidewalk right at its base and looking straight up, the tower soaring into the blue sky with dramatic perspective, a small window-washer platform hanging partway up its glass face, the tops of shorter neighboring buildings framing the edges of the picture to show how tall it is, and a few people walking past close by on the sidewalk at the bottom of the picture",
        "school": "a cheerful red-brick school building with big windows and a yellow school bus out front, children with backpacks walking in through the open front doors, a smiling teacher greeting them at the door, kids playing on the swings and slide in the playground beside it, a flagpole by the entrance",
        "hospital": "a large clean white hospital building with a big red cross symbol on the wall and a busy entrance, an ambulance at the entrance with its back doors open and two paramedics standing beside it, a nurse pushing a patient in a wheelchair along the path, doctors in white coats and nurses in scrubs walking in and out, a family arriving with a child holding a parent's hand, patients and visitors on a bench, no injured person anywhere, nothing on the roof",
        "fire-station": "a red-brick fire station with big open garage doors and a shiny red fire truck parked inside, firefighters in yellow gear standing beside the truck, hoses coiled on the wall, helmets and boots lined up neatly inside. No dogs.",
        "police-station": "a police station building with blue trim and two police cars parked out front, a police officer walking out of the front door, another officer standing beside a patrol car, a police motorcycle parked nearby",
        "airport": "an airport terminal building with big glass windows and a control tower, passenger airplanes parked at the gates with a jet bridge attached to one of them, a little baggage-cart train and a fuel truck on the tarmac, travelers with suitcases visible through the glass, another plane taking off into the sky behind",
        "train-station": "a busy train station with a long platform and a big arched roof, a bright red train waiting at the platform with its doors open and passengers with suitcases stepping aboard, a conductor standing on the platform, a big round station clock hanging from the roof, a second train arriving in the far distance",
        # framed close so the pumps and car fill the picture
        "gas-station": "a gas station with a canopy roof, framed fairly close so the pumps and car fill most of the picture, a driver holding the fuel nozzle in their car's tank, a small shop with lit windows beside the pumps, someone filling a tire at the air pump",
        "post-office": "a small post office building with a red mailbox out front and a mail van parked beside it, a mail carrier loading parcels into the back of the van, a child posting a letter into the red mailbox, stacks of parcels visible through the window",
        # inside view — the shelves of books say "library" better than any facade
        "library": "the inside of a bright, welcoming public library, tall wooden shelves full of colorful books, a librarian at the front desk checking out books, a parent reading a picture book to a toddler on a beanbag in a cozy children's corner, a child pulling a book off a low shelf, reading tables with lamps, a wheeled book cart",
        # big-box look in familiar Walmart-style blue and yellow, but no logo
        "supermarket": "a big-box supermarket with a wide blue facade and bright yellow accent stripes over the entrance, shoppers walking out pushing shopping carts full of grocery bags, one family loading bags from their cart into the trunk of their car in the parking lot, rows of parked cars and cart corrals",
        # inside view, like the library
        "restaurant": "the inside of a cozy, busy family restaurant, photographed from within the dining room with the camera standing among the tables, so no outside walls, street or sky are visible, warm lighting, families eating at tables with plates of food, a waiter carrying a tray of dishes between the tables, a chef in a white hat visible through the open kitchen window at the back",
        # inside view: dinosaur hall up front, a royal gallery through the archway
        "museum": "the inside of a grand museum hall with a high ceiling, a huge dinosaur skeleton as the centerpiece, families and children looking up at it in wonder, and through a wide archway at the side a royal gallery with a king's and queen's golden thrones, crowns, a sword and a suit of armor displayed behind glass",
        "stadium": "a big round sports stadium seen from above, tiers of seats around a green field, the stands filled with cheering crowds, players on the field in the middle of a game, tall floodlight towers around the rim",
        "factory": "a factory building with tall smokestacks puffing white steam and big sheds, workers in hard hats and hi-vis vests at the loading area, a forklift moving pallets, a conveyor belt visible through a big open door, trucks at the loading area",
        "warehouse": "a huge warehouse building with many loading dock doors and delivery trucks backed up to them, a forklift carrying a pallet into one of the trucks, tall racks of boxes visible through the open dock doors, workers in hi-vis vests, a delivery van pulling out",
        "barn": "a classic big red barn with white trim on a green farm, a silo beside it, its big front doors wide open showing hay bales and a cow and a horse in stalls inside, hay poking out of the open loft door, chickens pecking in the yard, a hay wagon and a plow parked beside the barn, a wooden fence, and far away in the background a small farmer driving a tractor across a field",
        # evening, so the beam shows — the one building not in daylight
        "lighthouse": "a tall red-and-white striped lighthouse on rocks by the sea in the evening, a deep blue sky with the last warm glow of sunset at the horizon, a bright beam of light shining out from the lamp across the sea, the keeper's cottage at its base with warm lit windows, a sailboat and a small fishing boat out at sea with tiny lights, waves splashing on the rocks",
        "castle": "a fairy-tale stone castle with tall round towers, pointed roofs and flags flying, its drawbridge lowered over a moat of water, a knight on horseback riding across the drawbridge, ducks swimming in the moat",
    },
    "garden": {
        "lawn-mower": "a red push lawn mower on a half-mowed green lawn, neat stripes of cut grass behind it",
        "leaf-blower": "a handheld orange leaf blower held by a gardener's gloved hand, blowing a swirl of colorful autumn leaves across a lawn",
        "rake": "a garden leaf rake with a long wooden handle leaning beside a pile of autumn leaves on the lawn",
        "wheelbarrow": "a green wheelbarrow with one front wheel, full of soil, standing in a vegetable garden",
        "watering-can": "a bright green metal watering can sprinkling water onto flowers",
        "garden-hose": "a coiled green garden hose with a spray nozzle on a reel beside a garden bed",
        "sprinkler": "a lawn sprinkler spraying sparkling arcs of water over a green lawn",
        "shovel": "a garden shovel with a wooden handle stuck in fresh brown soil beside a hole",
        "hedge-trimmer": "a yellow electric hedge trimmer with a long toothed blade beside a neatly trimmed green hedge",
        "grass-trimmer": "a red string grass trimmer with a long shaft and a round spinning head, trimming grass along a garden path",
        "pruning-shears": "a pair of red-handled pruning shears snipping a stem on a rose bush",
        "trowel": "a small hand trowel with a wooden handle digging into soil in a flower pot",
        "snow-blower": "a red snow blower clearing a snowy driveway, a big arc of snow shooting out of its chute",
        "pressure-washer": "a yellow pressure washer spraying a powerful jet of water that cleans a stripe across a dirty patio",
    },
    # Materials — three looks each (base, -2, -3). Where it's natural the
    # FIRST look is a cup, so wood/gold/steel/plastic/clay/glass line up as
    # the same object in different stuff: the material is the only change.
    "materials": {
        "wood": "a simple cup carved from light-colored wood, the wood grain clearly visible",
        "wood-2": "a stack of freshly cut wooden logs, their round tree rings showing on the cut ends",
        "wood-3": "a little pile of plain unpainted wooden toy building blocks with visible wood grain",
        "gold": "a shiny gold cup, gleaming and reflective",
        "gold-2": "a heap of shiny gold coins",
        "gold-3": "a pair of shiny gold bangles and a gold necklace on a plain cloth",
        "steel": "a shiny stainless steel drinking tumbler, the kind used in Indian homes, with soft reflections",
        "steel-2": "a shiny stainless steel cooking pot with a lid",
        "steel-3": "a shiny stainless steel spoon and fork side by side",
        "plastic": "a bright red plastic cup, glossy and smooth",
        "plastic-2": "a clear plastic water bottle with a blue plastic cap",
        "plastic-3": "a bright yellow plastic toy bucket and a blue plastic spade on sand",
        "clay": "a small unglazed terracotta clay cup (a kulhad) filled with tea",
        "clay-2": "a terracotta clay flower pot with a small green plant in it",
        "clay-3": "a potter's hands shaping a wet clay pot on a spinning potter's wheel",
        "fabric": "a neat stack of folded fabrics in different colors and patterns, the weave visible",
        "fabric-2": "a soft cotton t-shirt hanging on a wooden hanger",
        "fabric-3": "a needle and thread sewing two pieces of colorful fabric together, close up",
        "glass": "a clear drinking glass full of water, sparkling in the light",
        "glass-2": "a handful of colorful glass marbles, see-through and shiny",
        "glass-3": "a house window with clear glass panes, a garden visible through the glass",
        "paper": "an open picture book with its paper pages fanning out",
        "paper-2": "a folded white paper boat",
        "paper-3": "a crumpled ball of white paper next to a flat sheet of paper",
        "stone": "a pile of smooth round grey pebbles",
        "stone-2": "an old garden wall built from big rough stones",
        "stone-3": "a carved grey stone statue of a sitting lion",
        "rubber": "a loose pile of colorful stretchy rubber bands, one of them stretched between two fingers",
        "rubber-2": "a pair of shiny yellow rubber rain boots standing in a puddle",
        "rubber-3": "a black rubber car tyre standing upright, its tread pattern clearly visible",
        "wool": "a cozy knitted wool sweater, the knit stitches clearly visible",
        "wool-2": "a few soft fluffy balls of colorful wool yarn",
        "wool-3": "hands knitting wool yarn on two knitting needles, a half-finished scarf hanging down",
        "leather": "a pair of polished brown leather shoes",
        "leather-2": "a brown leather belt with a metal buckle, loosely coiled",
        "leather-3": "a brown leather handbag with stitched seams",
        "cardboard": "a brown cardboard delivery box, its flaps open",
        "cardboard-2": "a few brown cardboard tubes from toilet paper rolls",
        "cardboard-3": "a happy toddler peeking out of a playhouse fort made from big brown cardboard boxes",
        "wax": "an empty golden beeswax honeycomb, its six-sided wax cells clearly visible",
        "wax-2": "a lit white wax candle with melted wax dripping down its side",
        "wax-3": "a handful of colorful wax crayons, some with their paper wrappers",
    },
    # Sports — two players-in-action shots (base, -2) and one equipment
    # still life (-3) so the kit links to the game; the wide venue shot (-4)
    # is under "sports-venue". Lookalike
    # pairs carry their tell: cricket's stumps vs baseball's glove and
    # diamond.
    "sports": {
        "cricket": "a cricket batsman in white clothes and a helmet hitting the red ball with a wooden cricket bat, the three wooden stumps right behind him, on a green cricket ground in India",
        "cricket-2": "a bowler in white clothes running in and bowling a red cricket ball toward a batsman standing at the far stumps, on a green cricket pitch, seen from behind the bowler",
        "cricket-3": "a wooden cricket bat, a red leather cricket ball and three wooden stumps with bails on top, standing on green grass",
        "football": "a soccer player in a bright jersey kicking a black-and-white soccer ball on green grass, the ball in mid-air near his foot",
        "football-2": "a soccer ball flying into the net of a goal past a diving goalkeeper in gloves, on a green soccer field",
        "football-3": "a classic black-and-white soccer ball resting on green grass in front of a white goal with a net",
        "american-football": "an American football player in a shiny helmet and shoulder pads running with a brown oval American football tucked under his arm, on a green field with white yard lines",
        "american-football-2": "an American football quarterback in a helmet and shoulder pads throwing the brown oval football, the ball spiraling through the air",
        "american-football-3": "a brown leather American football with white laces lying on green grass next to a shiny football helmet",
        "basketball": "a basketball player leaping up toward the hoop with the orange basketball raised high in one hand, about to dunk: the ball is in the air just below the rim, not yet in the hoop, and his hand is still below the rim; a defender in a different colored jersey jumping beside him and two more players on the court around them, as if in the middle of a game, indoor wooden court",
        "basketball-2": "a basketball player bouncing an orange basketball while dribbling down a wooden court, the hoop in the background",
        "basketball-3": "an orange basketball sitting on a shiny wooden court floor right under a basketball hoop with a white net",
        "tennis": "a tennis player swinging a racket to hit a bright yellow tennis ball on a green hard court, the net behind her",
        "tennis-2": "a tennis player tossing a yellow tennis ball high in the air, about to serve, on a red clay tennis court",
        "tennis-3": "a tennis racket and three bright yellow tennis balls lying on a green tennis court beside the white line",
        "badminton": "a badminton player jumping to smash a white feathered shuttlecock with a light racket over a high net, in an indoor court",
        "badminton-2": "two children playing badminton in a garden, a white shuttlecock flying in the air between their rackets over a net",
        "badminton-3": "two badminton rackets crossed with a white feathered shuttlecock resting on them, on a green court floor",
        "hockey": "a field hockey player hitting a small white ball with a curved hockey stick on a blue artificial turf pitch",
        "hockey-2": "a field hockey goalkeeper in big padded gear blocking a white ball in front of the goal net, on blue turf",
        "hockey-3": "two curved wooden field hockey sticks and a small white hockey ball lying on green turf",
        "volleyball": "a volleyball player jumping high to spike a white-and-yellow volleyball over the net, indoors",
        "volleyball-2": "friends playing beach volleyball on sand, one player bumping the ball up with both arms, a net in front",
        "volleyball-3": "a white, yellow and blue volleyball resting on the floor right under a volleyball net",
        "table-tennis": "a table tennis player hitting a small white ball with a red paddle across a blue table tennis table with a little net",
        "table-tennis-2": "two children playing table tennis, the small white ball bouncing on the blue table between them",
        "table-tennis-3": "two red table tennis paddles and a small white ball on a blue table tennis table beside the low net",
        "baseball": "a baseball batter in a helmet swinging a wooden baseball bat at a white baseball, a catcher crouching behind him with a big mitt",
        "baseball-2": "a baseball pitcher on a dirt mound throwing a white baseball, wearing a leather glove, a baseball diamond behind him",
        "baseball-3": "a white baseball with red stitches resting in a brown leather baseball glove next to a wooden baseball bat, on grass",
        "golf": "a golfer swinging a golf club, the small white golf ball just flying off the tee, on a sunny green golf course",
        "golf-2": "a white golf ball at the edge of the hole on a smooth putting green, a short flagstick standing in the hole with a bright red flag at its top, the whole flag and pole inside the frame, seen from a few steps away",
        "golf-3": "a golf club and a white golf ball sitting on a wooden tee, on short green grass",
    },
    "sports-venue": {
        "cricket-4": "a big cricket stadium in India seen from high in the stands: a huge round green ground, the light brown pitch strip in the middle with stumps at each end, players in white spread out across the field, crowds in the stands all around",
        "football-4": "a soccer stadium seen from high in the stands: the whole rectangular green pitch with white lines, a goal with a net at each end, two teams in different colored jerseys playing, crowds all around",
        "american-football-4": "an American football stadium seen from high in the stands: the whole green field striped with white yard lines, colored end zones and tall yellow goal posts at both ends, two teams in helmets lined up facing each other, crowds all around",
        "basketball-4": "an indoor basketball arena seen from high in the seats: the whole shiny wooden court with painted lines, a hoop at each end, two teams playing, rows of seats with spectators under bright lights",
        "tennis-4": "a tennis stadium seen from high up behind one end: the whole green hard court with white lines and the net across the middle, one player at each end, a few ball kids, stands with spectators around the court",
        "badminton-4": "a big indoor sports hall with several green badminton courts side by side, each with a high white net, players in the middle of games on every court, bright hall lights",
        "hockey-4": "a field hockey stadium seen from high in the stands: the whole blue turf pitch with white lines, a goal with a net at each end, two teams with hockey sticks playing, stands around",
        "volleyball-4": "an indoor volleyball arena seen from high in the seats: the whole court with the tall net across the middle, a team of players on each side, rows of seats with spectators",
        "table-tennis-4": "a bright table tennis club room seen from one corner: several blue table tennis tables in a row, each with a little net, players hitting the ball across them, low barriers between the tables, big windows",
        "baseball-4": "a baseball stadium seen from high behind home plate: the brown dirt diamond with white bases, the pitcher on the mound in the middle, green outfield grass reaching to a far wall, players in their positions, crowds in the stands",
        "golf-4": "a wide view of a sunny golf course: a long green fairway leading to a round putting green with a red flag, a white sand bunker and a small blue pond, trees all around, a golfer small in the distance",
    },
    # My Day — ordered morning-to-night. Pajamas before Get Dressed and after
    # Play Time; the yellow t-shirt for the whole day between.
    "routine": {
        "wake-up": f"the boy {PJ} sitting up in his small bed, stretching both arms wide with a big sleepy yawn and smile, golden morning sunlight streaming through the bedroom window, a teddy bear beside his pillow.",
        "brush-teeth": f"the boy {PJ} standing on a little step stool at the bathroom sink, brushing his teeth with a small blue toothbrush, a bit of white foam on his lips, looking at himself in the mirror, bright morning bathroom.",
        "potty": f"the boy {PJ} top sitting happily on a small green toddler potty chair on the bathroom floor, holding a picture book, smiling proudly, tasteful and fully child-safe, bright bathroom.",
        "shower": f"the boy wearing blue swim shorts standing in a white bathtub under a gentle warm shower spray from a handheld shower head, a big pile of shampoo bubbles on his head and foam on his shoulders, water droplets sparkling, laughing with eyes squeezed shut, bright tiled bathroom with a rubber duck on the tub edge.",
        "get-dressed": f"the boy sitting on the edge of his bed pulling a yellow t-shirt down over his head with both hands, his head just popping through the neck hole with a grin, blue shorts already on, his dad kneeling beside him helping, morning bedroom.",
        "breakfast": f"the boy {DAY} sitting in his high chair at the kitchen table, spooning oatmeal with banana slices into his mouth, a small cup of milk beside the bowl, morning light in a cozy kitchen.",
        "go-to-school": f"the boy {DAY} with a small red backpack holding his dad's hand, walking up the path toward the front entrance of a cheerful little preschool building with a colorful sign-free facade, morning sunshine, seen from outside the school.",
        "circle-time": f"the boy {DAY} sitting cross-legged on a colorful round rug in a circle with five other toddlers, a friendly teacher sitting with them holding up an open picture book, bright preschool classroom with low shelves and paper crafts on the walls.",
        "lunch": f"the boy {DAY} sitting at a small low classroom table with two other toddlers, eating from an open lunchbox with a sandwich cut in triangles and grapes, drinking from a small bottle, sunny preschool lunch corner.",
        "nap-time": f"the boy {DAY} sleeping peacefully on a small nap cot under a soft blue blanket, hugging his teddy bear, other toddlers asleep on cots in the background, dimmed cozy preschool classroom with curtains drawn. His dad is NOT in this picture; no adults at all.",
        "play-outside": f"the boy {DAY} laughing while playing in a sandbox with two other toddlers, plastic buckets and shovels, a small slide and climbing frame behind them, bright preschool playground on a sunny afternoon. His dad is NOT in this picture; the only adult is a teacher far in the background.",
        "snack": f"the boy {DAY} sitting at a small table with other toddlers, holding up an apple slice with a big smile, a little plate of apple slices and crackers in front of him, afternoon preschool snack time. His dad is NOT in this picture; the only adult is a teacher far in the background.",
        "daddys-here": f"the boy {DAY} running across the classroom floor with both arms stretched wide open and a huge joyful smile toward his dad, who is crouching at the open classroom doorway with open arms ready to catch him, pickup time in a bright preschool classroom.",
        "walk-home": f"the boy {DAY} with his small red backpack walking hand in hand with his dad along a tree-lined neighborhood sidewalk, looking up and chatting happily, warm late-afternoon sunlight, houses and a mailbox in the background.",
        "park": f"the boy {DAY} sitting in a toddler bucket swing squealing with delight as his dad gently pushes the swing from behind, green park with big trees and a slide in the background, warm golden afternoon light.",
        "dinner": f"the boy {DAY} sitting in his high chair at the family dining table eating rice and vegetables with a small spoon, his dad sitting beside him at the table smiling, warm evening light from a pendant lamp, cozy dining room.",
        "play-time": f"the boy {DAY} sitting alone on the living room rug happily stacking colorful wooden blocks into a tall tower, toy cars scattered around him, warm evening lamp light, cozy living room.",
        "story-time": f"the boy {PJ} snuggled in bed next to his dad, who is sitting on the bed reading a big picture book aloud, the boy pointing at a page with wide eyes, soft bedside lamp glow, nighttime bedroom.",
        "sleep": f"the boy {PJ} fast asleep in his small bed under a cozy blanket, hugging his teddy bear, a soft night light glowing, a crescent moon and stars visible through the bedroom window, peaceful dark blue night.",
    },
}
PROJECT_ROOT = os.path.join(os.path.dirname(__file__), "..")
OUTPUT_BASE = os.path.join(PROJECT_ROOT, "public", "concepts")

# Custom output directories for non-object categories
# Categories not listed here default to public/concepts/<category>/
OUTPUT_DIRS = {
    "emotions": os.path.join(PROJECT_ROOT, "public", "concepts", "emotions"),
    "emotions-real": os.path.join(PROJECT_ROOT, "public", "concepts", "emotions", "real"),
    "sports-venue": os.path.join(PROJECT_ROOT, "public", "concepts", "sports"),
    "opposites": os.path.join(PROJECT_ROOT, "public", "opposites"),
    "opposites-scenes": os.path.join(PROJECT_ROOT, "public", "opposites", "scenes"),
    "letter-sounds": os.path.join(PROJECT_ROOT, "public", "phonics", "letters"),
    "phonics-words": os.path.join(PROJECT_ROOT, "public", "phonics", "words"),
}

WEBP_SIZE = 1024
WEBP_QUALITY = 80

# Cross-project generated-image library (/mnt/data/genlab). Archiving must
# never break generation, so failures are reported and swallowed.
GENLAB_DIR = "/mnt/data/genlab"


def archive_to_genlab(output_path, prompt, provider, model, category, item_name,
                      status="accepted", notes=None):
    try:
        if GENLAB_DIR not in sys.path:
            sys.path.insert(0, GENLAB_DIR)
        import genlab
        genlab.record(
            output_path,
            prompt=prompt,
            provider=provider,
            model=model,
            project="toddlearn",
            category=category,
            item=item_name,
            status=status,
            notes=notes,
        )
    except Exception as e:
        print(f"  ⚠  genlab archive failed for {category}/{item_name}: {e}")


def get_output_dir(category):
    """Get the output directory for a category."""
    return OUTPUT_DIRS.get(category, os.path.join(OUTPUT_BASE, category))


def _save_webp(image, output_path):
    if image.size != (WEBP_SIZE, WEBP_SIZE):
        image = image.resize((WEBP_SIZE, WEBP_SIZE), Image.LANCZOS)
    image.save(output_path, "WEBP", quality=WEBP_QUALITY)
    return os.path.getsize(output_path) // 1024


def _generate_gemini(prompt, output_path):
    response = get_gemini_client().models.generate_content(
        model=MODEL,
        contents=[prompt],
        config=types.GenerateContentConfig(
            response_modalities=["Text", "Image"],
            image_config=types.ImageConfig(
                aspect_ratio="1:1",
                image_size="1K",
            ),
        ),
    )

    for part in response.candidates[0].content.parts:
        if part.inline_data is not None:
            image = Image.open(BytesIO(part.inline_data.data))
            size_kb = _save_webp(image, output_path)
            print(f"  ✅ Saved: {output_path} ({WEBP_SIZE}x{WEBP_SIZE}, {size_kb}KB)")
            return True
        elif part.text is not None:
            print(f"  ℹ  Model note: {part.text[:100]}")
    return False


def _generate_openai(prompt, output_path):
    result = get_openai_client().images.generate(
        model=OPENAI_MODEL,
        prompt=prompt,
        size="1024x1024",
        quality="medium",
    )
    image_bytes = base64.b64decode(result.data[0].b64_json)
    image = Image.open(BytesIO(image_bytes))
    size_kb = _save_webp(image, output_path)
    print(f"  ✅ Saved: {output_path} ({WEBP_SIZE}x{WEBP_SIZE}, {size_kb}KB)")
    return True


def generate_image(category, item_name, subject_desc, force=False, provider="gemini"):
    """Generate and save a single image as compressed WebP. Returns True on success."""
    output_dir = get_output_dir(category)
    os.makedirs(output_dir, exist_ok=True)
    output_path = os.path.join(output_dir, f"{item_name}.webp")

    if os.path.exists(output_path) and not force:
        print(f"  ⏭  Skipping {category}/{item_name} (already exists)")
        return True

    style = STYLE_PROMPTS.get(category, STYLE_PROMPTS["animals"])
    prompt = style.format(subject=subject_desc)

    print(f"  🎨 Generating {category}/{item_name} via {provider}...")

    try:
        if provider == "openai":
            ok = _generate_openai(prompt, output_path)
        else:
            ok = _generate_gemini(prompt, output_path)
            if not ok:
                print(f"  ❌ No image returned for {category}/{item_name}")
        if ok:
            model = OPENAI_MODEL if provider == "openai" else MODEL
            archive_to_genlab(output_path, prompt, provider, model, category, item_name)
        return ok

    except Exception as e:
        print(f"  ❌ Error generating {category}/{item_name}: {e}")
        return False


def main():
    parser = argparse.ArgumentParser(description="Generate images for Kids Learning App")
    parser.add_argument("--category", type=str, help="Generate only this category (e.g. animals, bodyparts, emotions, opposites, opposites-scenes)")
    parser.add_argument("--item", type=str, help="Generate only this item (requires --category)")
    parser.add_argument("--force", action="store_true", help="Overwrite existing images")
    parser.add_argument("--provider", choices=["gemini", "openai"], default="openai", help="Image generation provider")
    parser.add_argument("--limit", type=int, help="Limit to first N items per category (useful for testing)")
    args = parser.parse_args()

    if args.item and not args.category:
        parser.error("--item requires --category")

    categories = {args.category: ITEMS[args.category]} if args.category else ITEMS

    total = sum(len(items) for items in categories.values())
    success = 0
    failed = 0
    skipped = 0

    print(f"\n📸 Generating {total} images across {len(categories)} categories\n")

    for category, items in categories.items():
        print(f"\n{'='*50}")
        print(f"📁 Category: {category.upper()} ({len(items)} items)")
        print(f"{'='*50}")

        target_items = {args.item: items[args.item]} if args.item else items
        if args.limit:
            target_items = dict(list(target_items.items())[:args.limit])

        for item_name, subject_desc in target_items.items():
            output_path = os.path.join(get_output_dir(category), f"{item_name}.webp")
            if os.path.exists(output_path) and not args.force:
                skipped += 1
                print(f"  ⏭  Skipping {category}/{item_name} (exists)")
                continue
            ok = generate_image(category, item_name, subject_desc, force=args.force, provider=args.provider)

            if ok:
                success += 1
            else:
                failed += 1

            # Brief pause between API calls to avoid rate limiting
            time.sleep(1)

    print(f"\n{'='*50}")
    print(f"📊 Results: {success} generated, {skipped} skipped, {failed} failed")
    print(f"{'='*50}\n")

    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())

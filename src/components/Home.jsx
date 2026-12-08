import { Link } from 'react-router-dom';
import { Settings } from 'lucide-react';
import StickerShelf from './ui/StickerShelf';
import StyleToggle from './ui/StyleToggle';
import { stylesForCategory } from '../lib/imageStyles';
import { objectIcons } from '../data/numbers';
import {
  additionObjects,
  ADDITION_MAXES,
  DEFAULT_ADDITION_MAX,
  DEFAULT_ADDITION_OBJECT,
} from '../data/addition';
import { homeCategories } from '../data/categories';
import { isLessonVisible, isLessonAvailable, newLessonKeys } from '../data/lessons';
import { useChildProfile, DEFAULT_CHILD_NAME } from '../context/ChildProfileContext';
import { useLocale } from '../context/LocaleContext';
import { useFamily } from '../context/FamilyContext';
import useChildSetting from '../hooks/useChildSetting';

const NUMBER_RANGES = ['10', '20', '30', '40'];

const Home = () => {
  const { activeChild } = useChildProfile();
  const { isChildLogin } = useFamily();
  const { locale, t } = useLocale();
  const enabledLessons = activeChild?.settings?.enabledLessons;

  const objectKeys = Object.keys(objectIcons);
  const [savedObjectType, setObjectType] = useChildSetting('objectType', 'strawberries');
  const objectType = objectIcons[savedObjectType] ? savedObjectType : 'strawberries';

  const cycleObjectType = () => {
    setObjectType(objectKeys[(objectKeys.indexOf(objectType) + 1) % objectKeys.length]);
  };

  // 1–10 → 1–20 → 1–30 → 1–40 → back around; the lesson lays out ten-frames
  // for the whole range up front (see ui/CountingFrames)
  const [numberMax, setNumberMax] = useChildSetting('numberMax', '10');
  const toggleNumberMax = () => {
    const idx = NUMBER_RANGES.indexOf(numberMax);
    setNumberMax(NUMBER_RANGES[(idx + 1) % NUMBER_RANGES.length]);
  };

  // Addition card: biggest sum (5/10) and what fills the crates
  const [additionMax, setAdditionMax] = useChildSetting('additionMax', DEFAULT_ADDITION_MAX);
  const toggleAdditionMax = () => {
    const idx = ADDITION_MAXES.indexOf(additionMax);
    setAdditionMax(ADDITION_MAXES[(idx + 1) % ADDITION_MAXES.length]);
  };
  const additionKeys = Object.keys(additionObjects);
  const [savedAdditionObject, setAdditionObject] = useChildSetting('additionObject', DEFAULT_ADDITION_OBJECT);
  const additionObject = additionObjects[savedAdditionObject]
    ? savedAdditionObject
    : DEFAULT_ADDITION_OBJECT;
  const cycleAdditionObject = () => {
    setAdditionObject(
      additionKeys[(additionKeys.indexOf(additionObject) + 1) % additionKeys.length]
    );
  };

  // ABC/abc on the Alphabets, Letter Sounds and Typing cards — one setting
  // all three lessons read, so flipping any pill flips them all
  const [letterCase, setLetterCase] = useChildSetting('letterCase', 'capital', {
    legacyKey: 'setting-letterCase',
  });
  const toggleLetterCase = () => {
    setLetterCase(letterCase === 'capital' ? 'small' : 'capital');
  };

  // 2D/3D on the Shapes card: flat shapes, or solids the child can turn
  const [savedShapeDim, setShapeDim] = useChildSetting('shapeDim', '2d');
  const shapeDim = savedShapeDim === '3d' ? '3d' : '2d';
  const toggleShapeDim = () => setShapeDim(shapeDim === '3d' ? '2d' : '3d');
  // …and for 3D, the look: the plain checker, or real-world skins (a
  // sandstone pyramid, half an orange) that change each time a slide returns
  const [savedShapeLook, setShapeLook] = useChildSetting('shapeLook', 'plain');
  const shapeLook = savedShapeLook === 'real' ? 'real' : 'plain';
  const toggleShapeLook = () => setShapeLook(shapeLook === 'real' ? 'plain' : 'real');

  // Cards that alias a nested lesson (Letter Sounds → phonics.letters) are
  // checked under their registry key, not their card id
  const visibleCategories = homeCategories.filter((cat) => {
    const key = cat.lessonKey ?? cat.id;
    return isLessonAvailable(locale, key) && isLessonVisible(enabledLessons, key);
  });

  const greetName =
    activeChild && activeChild.name !== DEFAULT_CHILD_NAME ? activeChild.name : null;
  const hasNewLessons = newLessonKeys(enabledLessons).length > 0;

  return (
    // Outer div scrolls, inner div grows: with 9 cards the grid is taller
    // than short/landscape viewports, and justify-center inside a clipped
    // container would cut off both the first and last rows.
    <div className="h-full bg-gradient-to-br from-indigo-100 via-purple-50 to-pink-100 overflow-y-auto">
      <div className="min-h-full flex flex-col items-center justify-center p-4">
      <h1 className="text-4xl md:text-6xl font-bold text-gray-800 mb-4 text-center">
        ToddLearn
      </h1>
      <p className="text-lg md:text-xl text-gray-600 mb-8 md:mb-12 text-center">
        {greetName
          ? t('home.greeting', { name: greetName })
          : t('home.choose')}
      </p>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 md:gap-6 max-w-5xl w-full">
        {visibleCategories.map((category) => {
          const IconComponent = category.icon;
          const darkText = category.textColor === 'text-gray-900';
          const hasPill =
            category.id === 'numbers' ||
            category.id === 'addition' ||
            category.id === 'alphabets' ||
            category.id === 'letter-sounds' ||
            category.id === 'shapes' ||
            Boolean(stylesForCategory(category.id));
          // Pills are siblings positioned over the card, not children of the
          // Link — nested interactive elements are invalid HTML and a tap
          // aimed at the card could silently flip a setting.
          const pillBase = `${
            darkText
              ? 'bg-black/10 hover:bg-black/20 text-gray-900'
              : 'bg-white/20 hover:bg-white/30 text-white'
          } text-sm rounded-full px-4 py-2 transition-colors whitespace-nowrap`;
          const pillPos = 'absolute bottom-3 left-1/2 -translate-x-1/2';
          return (
            // The wrapper scales on hover so the card and its overlaid pill
            // move as one unit, matching the old nested layout.
            <div
              key={category.id}
              className="group relative transform transition-transform duration-200 motion-safe:hover:scale-105"
            >
              <Link
                to={category.path ?? `/${category.id}`}
                className={`${category.color} ${category.hoverColor} ${category.textColor} h-full rounded-2xl p-6 md:p-8 shadow-lg transition-all duration-200 group-hover:shadow-xl flex flex-col items-center justify-center gap-3`}
              >
                <IconComponent size={48} className="md:w-16 md:h-16" />
                <span className="text-3xl md:text-5xl font-bold">
                  {category.preview}
                </span>
                <span className="text-lg md:text-xl font-semibold">
                  {t(`cat.${category.id}`)}
                </span>
                {hasPill ? (
                  <span className="h-9" aria-hidden="true" />
                ) : category.description ? (
                  <span
                    className={`text-sm hidden md:block ${darkText ? 'text-gray-900/80' : 'text-white/90'}`}
                  >
                    {t(`cat.${category.id}.desc`)}
                  </span>
                ) : null}
              </Link>
              {category.id === 'numbers' ? (
                <div className={`${pillPos} flex items-center gap-2`}>
                  <button onClick={toggleNumberMax} className={pillBase}>
                    1–{numberMax}
                  </button>
                  <button
                    onClick={cycleObjectType}
                    aria-label={`Counting object: ${objectType}. Tap for the next one.`}
                    title="Change counting object"
                    className={`${pillBase} px-3`}
                  >
                    {objectIcons[objectType]}
                  </button>
                </div>
              ) : category.id === 'addition' ? (
                <div className={`${pillPos} flex items-center gap-2`}>
                  <button onClick={toggleAdditionMax} className={pillBase}>
                    {t('addition.upTo', { n: additionMax })}
                  </button>
                  <button
                    onClick={cycleAdditionObject}
                    aria-label={`Adding object: ${additionObject}. Tap for the next one.`}
                    title="Change the objects in the crates"
                    className={`${pillBase} px-3`}
                  >
                    {additionObjects[additionObject].emoji}
                  </button>
                </div>
              ) : category.id === 'alphabets' || category.id === 'letter-sounds' || category.id === 'typing' ? (
                <button
                  onClick={toggleLetterCase}
                  aria-pressed={letterCase === 'small'}
                  className={`${pillBase} ${pillPos}`}
                >
                  {letterCase === 'capital' ? 'ABC' : 'abc'}
                </button>
              ) : category.id === 'shapes' ? (
                <div className={`${pillPos} flex items-center gap-2`}>
                  <button
                    onClick={toggleShapeDim}
                    aria-label={`${shapeDim.toUpperCase()} shapes. Tap for ${shapeDim === '3d' ? '2D' : '3D'}.`}
                    className={pillBase}
                  >
                    {shapeDim === '3d' ? '3D' : '2D'}
                  </button>
                  {shapeDim === '3d' && (
                    <button
                      onClick={toggleShapeLook}
                      aria-label={`${shapeLook === 'real' ? 'Real-world' : 'Plain'} look. Tap for ${shapeLook === 'real' ? 'plain' : 'real-world'}.`}
                      className={pillBase}
                    >
                      {shapeLook === 'real' ? '🍊 Real' : '🏁 Plain'}
                    </button>
                  )}
                </div>
              ) : stylesForCategory(category.id) ? (
                <StyleToggle
                  category={category.id}
                  className={`${pillBase} ${pillPos}`}
                />
              ) : null}
            </div>
          );
        })}
      </div>

      <StickerShelf />

      <div className="mt-8 md:mt-12 flex flex-col items-center gap-3">
        <span className="text-gray-500 text-sm">
          {t('home.navHint')}
        </span>
        {!isChildLogin && (
        <Link
          to="/parent"
          className="relative mt-1 flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 transition-colors"
        >
          <Settings size={16} />
          {t('home.parents')}
          {hasNewLessons && (
            <span
              className="absolute -top-1 -right-3 w-2.5 h-2.5 rounded-full bg-amber-400"
              title="New lessons available"
            />
          )}
        </Link>
        )}
      </div>
      </div>
    </div>
  );
};

export default Home;

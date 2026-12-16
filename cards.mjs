// Blend In topic cards: original content, 16 words per card, grouped into
// themes the host can switch on and off. A card's key is "<theme>/<n>".

const t = (topic, words) => ({ topic, words: words.split(",").map((w) => w.trim()) });

export const THEMES = [
  {
    id: "food", name: "Food & Drink", emoji: "🍔",
    cards: [
      t("Breakfast", "Pancakes, Waffles, Bacon, Cereal, Oatmeal, Omelette, Toast, Bagel, Croissant, Yogurt, Smoothie, Hash Browns, French Toast, Granola, Muffin, Orange Juice"),
      t("Fast Food", "Burger, Fries, Hot Dog, Pizza, Tacos, Fried Chicken, Nuggets, Milkshake, Burrito, Onion Rings, Sub Sandwich, Soda, Nachos, Corn Dog, Chili, Wings"),
      t("Desserts", "Cheesecake, Brownie, Ice Cream, Cupcake, Donut, Apple Pie, Tiramisu, Cookie, Pudding, Macaron, Churro, Fudge, Sundae, Cobbler, Crème Brûlée, Popsicle"),
      t("Drinks", "Coffee, Tea, Lemonade, Hot Chocolate, Milk, Root Beer, Iced Tea, Kombucha, Espresso, Apple Cider, Energy Drink, Sparkling Water, Coconut Water, Chai, Eggnog, Boba"),
    ],
  },
  {
    id: "animals", name: "Animals", emoji: "🦁",
    cards: [
      t("Zoo Animals", "Lion, Giraffe, Elephant, Zebra, Hippo, Gorilla, Penguin, Kangaroo, Panda, Rhino, Flamingo, Tiger, Koala, Cheetah, Camel, Meerkat"),
      t("Ocean Life", "Shark, Dolphin, Octopus, Jellyfish, Whale, Seahorse, Starfish, Crab, Sea Turtle, Lobster, Clownfish, Squid, Stingray, Seal, Coral, Eel"),
      t("Pets", "Dog, Cat, Hamster, Goldfish, Parrot, Rabbit, Guinea Pig, Turtle, Ferret, Snake, Lizard, Hedgehog, Mouse, Canary, Chinchilla, Tarantula"),
      t("On the Farm", "Cow, Pig, Chicken, Sheep, Goat, Horse, Duck, Donkey, Llama, Turkey, Rooster, Goose, Alpaca, Tractor, Barn, Scarecrow"),
      t("Creepy Crawlies", "Ant, Bee, Butterfly, Ladybug, Mosquito, Spider, Beetle, Grasshopper, Dragonfly, Firefly, Moth, Cricket, Wasp, Caterpillar, Termite, Praying Mantis"),
    ],
  },
  {
    id: "places", name: "Places", emoji: "🏙️",
    cards: [
      t("Around Town", "Library, Bakery, Post Office, Gym, Bank, Pharmacy, Hospital, Fire Station, Park, Museum, Cinema, Bowling Alley, Laundromat, Gas Station, Diner, Barbershop"),
      t("Rooms of a House", "Kitchen, Bedroom, Bathroom, Garage, Attic, Basement, Living Room, Dining Room, Laundry Room, Closet, Office, Nursery, Pantry, Porch, Hallway, Playroom"),
      t("Vacation Spots", "Beach, Ski Resort, Cruise Ship, Theme Park, Campground, Desert, Rainforest, Island, Lake Cabin, Big City, Vineyard, Hot Spring, Safari, Castle, Waterfall, National Park"),
    ],
  },
  {
    id: "travel", name: "Travel", emoji: "✈️",
    cards: [
      t("Countries", "Japan, Brazil, Canada, Egypt, France, India, Mexico, Italy, Australia, Kenya, Iceland, Peru, Greece, Thailand, Norway, Morocco"),
      t("Japanese Food", "Sushi, Ramen, Tempura, Udon, Mochi, Miso Soup, Onigiri, Yakitori, Gyoza, Katsu, Takoyaki, Matcha, Bento, Okonomiyaki, Edamame, Sashimi"),
      t("Road Trip", "Gas Station, Snacks, Playlist, Map, Rest Stop, Motel, Traffic, Toll Booth, Billboard, Speeding Ticket, Road Sign, Flat Tire, License Plate, Sunglasses, Cooler, Detour"),
      t("At the Airport", "Passport, Boarding Pass, Suitcase, Security, Gate, Runway, Pilot, Jet Lag, Duty Free, Layover, Carry-On, Customs, Baggage Claim, Window Seat, Delay, Neck Pillow"),
    ],
  },
  {
    id: "entertainment", name: "Entertainment", emoji: "🎬",
    cards: [
      t("Movie Genres", "Horror, Comedy, Western, Romance, Sci-Fi, Musical, Documentary, Action, Fantasy, Mystery, Animation, Thriller, Superhero, War, Heist, Sports"),
      t("Instruments", "Guitar, Piano, Drums, Violin, Trumpet, Saxophone, Flute, Cello, Harp, Ukulele, Banjo, Harmonica, Accordion, Tuba, Xylophone, Bagpipes"),
      t("Party Time", "Balloons, Cake, Piñata, Karaoke, Confetti, Party Hat, DJ, Streamers, Candles, Presents, Costume, Dance Floor, Punch, Photo Booth, Fireworks, Limbo"),
      t("Games People Play", "Chess, Checkers, Poker, Bingo, Dominoes, Solitaire, Backgammon, Go Fish, Charades, Crossword, Jigsaw Puzzle, Mahjong, Trivia, Dice, Tic-Tac-Toe, Hangman"),
    ],
  },
  {
    id: "sports", name: "Sports & Outdoors", emoji: "🧗",
    cards: [
      t("Sports", "Soccer, Basketball, Tennis, Baseball, Golf, Hockey, Volleyball, Rugby, Boxing, Swimming, Cycling, Surfing, Skiing, Wrestling, Archery, Bowling"),
      t("Olympic Events", "Sprint, Marathon, High Jump, Pole Vault, Gymnastics, Fencing, Diving, Rowing, Judo, Shot Put, Figure Skating, Bobsled, Curling, Triathlon, Javelin, Hurdles"),
      t("Camping", "Tent, Campfire, Marshmallows, Flashlight, Sleeping Bag, Hiking Boots, Compass, Lantern, Canoe, Fishing Rod, Bug Spray, Trail Mix, Trail Map, Backpack, Hammock, Pocketknife"),
      t("Climbing", "Chalk, Harness, Rope, Carabiner, Belay, Crimp, Jug, Sloper, Bouldering, Hangboard, Crash Pad, Helmet, Quickdraw, Summit, Overhang, Climbing Shoes"),
    ],
  },
  {
    id: "everyday", name: "Everyday Life", emoji: "🏠",
    cards: [
      t("In the Kitchen", "Spatula, Toaster, Blender, Fridge, Microwave, Kettle, Whisk, Frying Pan, Oven Mitt, Cutting Board, Colander, Rolling Pin, Ladle, Can Opener, Dishwasher, Grater"),
      t("Jobs", "Doctor, Teacher, Chef, Pilot, Firefighter, Farmer, Plumber, Lawyer, Dentist, Artist, Astronaut, Mechanic, Nurse, Police Officer, Scientist, Barista"),
      t("Clothing", "Jeans, Sweater, Hoodie, Scarf, Sneakers, Boots, Raincoat, Pajamas, Tuxedo, Swimsuit, Mittens, Beanie, Sandals, Necktie, Overalls, Dress"),
      t("School Days", "Backpack, Pencil, Homework, Recess, Cafeteria, Locker, Textbook, Chalkboard, Principal, Field Trip, Spelling Bee, Gym Class, Report Card, Calculator, Yearbook, Lunchbox"),
      t("Technology", "Smartphone, Laptop, Headphones, Wi-Fi, Robot, Drone, Smartwatch, Keyboard, Printer, Video Game, Satellite, Webcam, Charger, Tablet, Virtual Reality, Password"),
    ],
  },
  {
    id: "seasons", name: "Seasons & Holidays", emoji: "🎃",
    cards: [
      t("Winter", "Snowman, Sled, Hot Cocoa, Icicle, Mittens, Fireplace, Snowball, Blizzard, Ice Skates, Igloo, Snow Shovel, Scarf, Snowflake, Ski Lift, Frost, Snow Day"),
      t("Summer", "Sunscreen, Pool, Popsicle, Barbecue, Flip-Flops, Sunglasses, Lemonade, Beach Ball, Sprinkler, Watermelon, Road Trip, Fireworks, Ice Cream Truck, Sandcastle, Hammock, Fan"),
      t("Halloween", "Pumpkin, Ghost, Witch, Vampire, Costume, Candy, Haunted House, Black Cat, Skeleton, Zombie, Spider Web, Bat, Mummy, Werewolf, Trick-or-Treat, Cauldron"),
      t("Holidays", "Christmas, Thanksgiving, New Year's, Valentine's Day, Easter, Halloween, Hanukkah, Diwali, Lunar New Year, Fourth of July, Mother's Day, Birthday, St. Patrick's Day, Earth Day, Kwanzaa, Graduation"),
    ],
  },
  {
    id: "fantasy", name: "Fantasy & Sci-Fi", emoji: "🐉",
    cards: [
      t("Fantasy", "Dragon, Wizard, Unicorn, Castle, Knight, Elf, Troll, Potion, Fairy, Giant, Mermaid, Phoenix, Goblin, Spellbook, Crown, Enchanted Forest"),
      t("Outer Space", "Moon, Mars, Astronaut, Rocket, Black Hole, Comet, Galaxy, Satellite, Alien, Telescope, Meteor, Saturn, Space Station, Sun, Nebula, Spacesuit"),
      t("Superpowers", "Flying, Invisibility, Super Strength, Telepathy, Time Travel, Teleporting, Laser Eyes, Shape-Shifting, Super Speed, X-Ray Vision, Healing, Mind Control, Breathing Underwater, Freezing, Fire Breathing, Talking to Animals"),
    ],
  },
];

export const THEME_BY_ID = new Map(THEMES.map((th) => [th.id, th]));

// Every built-in card, keyed "<theme>/<index>".
export const CARDS = new Map(
  THEMES.flatMap((th) => th.cards.map((c, i) => [`${th.id}/${i}`, { ...c, themeId: th.id }]))
);

// What the lobby shows: themes with their cards' keys and topics (not the words).
export const deckSummary = () =>
  THEMES.map(({ id, name, emoji, cards }) => ({
    id, name, emoji,
    topics: cards.map((c) => c.topic),
    cards: cards.map((c, i) => ({ key: `${id}/${i}`, topic: c.topic })),
  }));
